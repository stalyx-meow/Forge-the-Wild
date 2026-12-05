import { expect,test } from 'vitest';
import { VERSION,TICK_RATE } from '../packages/protocol/src/index.js';
import type { Action } from '../packages/protocol/src/index.js';
import { Simulation } from '../packages/simulation/src/index.js';
import { makeFacility } from '../packages/simulation/src/facilities.ts';
import { createWorld } from '../packages/world/src/index.js';

const world=createWorld(285);
function fixture() {
  const sim=new Simulation(world,undefined,{primitive:true});
  let seq=0;
  const command=(payload:Action)=>sim.dispatch('operator',{v:VERSION,type:'command',seq,requestId:`primitive-${seq++}`,payload});
  const advance=(seconds:number)=>{for(let tick=0;tick<seconds*TICK_RATE;tick++) sim.step();};
  const restoreStock=(stock:Record<string,number>)=>{
    const patch=Object.entries(stock).map(([id,amount])=>({id,amount}));
    sim.restoreExpedition({...sim.expeditionSave(),slots:[...patch,...Array(24-patch.length).fill(null)]});
  };
  return {sim,command,advance,restoreStock};
}
test('handcraft, place, feed, process, and collect an iron ingot via charcoal',()=>{
  const {sim,command,advance,restoreStock}=fixture();
  restoreStock({wood:8,stone:12,iron_ore:2});
  expect(command({action:'craft',recipeId:'stone_pickaxe',amount:1}).type).toBe('ack');
  expect(command({action:'craft',recipeId:'build_kiln',amount:1}).type).toBe('ack');
  expect(command({action:'craft',recipeId:'build_furnace',amount:1}).type).toBe('ack');
  expect(command({action:'place',kind:'kiln',x:1,y:0,rotation:0})).toMatchObject({code:'INSUFFICIENT'});
  advance(24);
  expect(sim.snapshot().inventory.stone_pickaxe).toBe(1);
  expect(command({action:'place',kind:'kiln',x:1,y:0,rotation:0}).type).toBe('ack');
  expect(command({action:'place',kind:'furnace',x:-1,y:1,rotation:0}).type).toBe('ack');
  expect(command({action:'supply',entityId:'1,0',itemId:'wood',amount:2}).type).toBe('ack');
  advance(9);
  expect(command({action:'unload',entityId:'1,0',itemId:'charcoal',amount:1}).type).toBe('ack');
  expect(command({action:'supply',entityId:'-1,1',itemId:'charcoal',amount:1}).type).toBe('ack');
  expect(command({action:'supply',entityId:'-1,1',itemId:'iron_ore',amount:2}).type).toBe('ack');
  advance(4);
  const resumed=new Simulation(world,undefined,{primitive:true});
  resumed.restoreExpedition(JSON.parse(JSON.stringify(sim.expeditionSave())));
  expect(resumed.snapshot().facilities).toEqual(sim.snapshot().facilities);
  advance(5);
  expect(command({action:'unload',entityId:'-1,1',itemId:'iron_ingot',amount:1}).type).toBe('ack');
  expect(sim.snapshot().inventory.iron_ingot).toBe(1);
  expect(sim.snapshot().inventory.charcoal??0).toBe(0);
  expect(sim.snapshot().inventory.iron_ore??0).toBe(0);
});

test('a paused furnace accepts manual supplies but produces only after it is started',()=>{
  const {sim,command,advance,restoreStock}=fixture();
  restoreStock({furnace:1,iron_ore:2,charcoal:1,stone:1});
  expect(command({action:'place',kind:'furnace',x:-1,y:1,rotation:0}).type).toBe('ack');
  const entityId='-1,1';
  expect(command({action:'setEnabled',entityId,enabled:false}).type).toBe('ack');
  expect(command({action:'supply',entityId,itemId:'stone',amount:1})).toMatchObject({code:'INVALID'});
  expect(command({action:'supply',entityId,itemId:'iron_ore',amount:2}).type).toBe('ack');
  expect(command({action:'supply',entityId,itemId:'charcoal',amount:1}).type).toBe('ack');
  advance(10);
  expect(sim.snapshot().facilities?.[0]).toMatchObject({job:null,input:{iron_ore:2,charcoal:1},output:{}});
  expect(command({action:'setEnabled',entityId,enabled:true}).type).toBe('ack');
  advance(1);
  expect(command({action:'setRecipe',entityId,recipeId:'copper'})).toMatchObject({code:'RECIPE_RUNNING'});
  advance(10);
  expect(sim.snapshot().facilities?.[0]).toMatchObject({job:null,input:{},output:{iron_ingot:1}});
  expect(sim.snapshot().inventory).toEqual({stone:1});
});

test('blocked placement and oversized device transfers report the cause without moving inventory',()=>{
  const {sim,command,restoreStock}=fixture();
  restoreStock({furnace:1,iron_ore:70});
  expect(command({action:'place',kind:'furnace',x:0,y:0,rotation:0})).toMatchObject({code:'PLAYER_IN_FOOTPRINT'});
  expect(sim.snapshot().inventory.furnace).toBe(1);
  expect(command({action:'place',kind:'furnace',x:1,y:0,rotation:0}).type).toBe('ack');
  expect(command({action:'supply',entityId:'1,0',itemId:'iron_ore',amount:65})).toMatchObject({code:'INPUT_FULL'});
  expect(sim.snapshot().inventory.iron_ore).toBe(70);
  expect(sim.snapshot().facilities?.[0].input).toEqual({});
});

test('a legacy destroyed kiln resumes from its saved batch while a deliberate pause is retained',()=>{
  const {sim,advance}=fixture();
  const save=sim.expeditionSave();
  const kiln=makeFacility('kiln',1,0,0);
  kiln.enabled=false;
  kiln.input.wood=64;
  kiln.job={recipeId:'charcoal',left:48,duration:160};
  const paused=makeFacility('kiln',-1,1,0);
  paused.enabled=false;
  const wall=makeFacility('wall',0,-2,0);
  save.facilities=[kiln,paused,wall];
  save.defense!.health={[kiln.id]:0,[paused.id]:8,[wall.id]:12};
  sim.restoreExpedition(save);
  expect(sim.snapshot().defense?.health).toEqual({[wall.id]:12});
  expect(sim.snapshot().facilities?.[0]).toMatchObject({enabled:true,job:{left:48},input:{wood:64}});
  expect(sim.snapshot().facilities?.[1].enabled).toBe(false);
  advance(3);
  expect(sim.snapshot().facilities?.[0].output).toEqual({charcoal:1});
});

test('hunger drains, food restores it, starvation respawns and drops recoverable inventory',()=>{
  const {sim,command,advance,restoreStock}=fixture();
  restoreStock({stone:3,food:1});
  advance(60);
  expect(sim.snapshot().survival?.hunger).toBeLessThan(100);
  expect(command({action:'eat'}).type).toBe('ack');
  expect(sim.snapshot().survival?.hunger).toBe(100);
  expect(sim.snapshot().survival?.oxygen).toBe(100);
  for(let second=0;second<1200&&!sim.snapshot().drops?.length;second++) advance(1);
  expect(sim.snapshot().drops?.[0].stock.stone).toBe(3);
  expect(sim.snapshot().inventory.stone??0).toBe(0);
  sim.step();
  expect(sim.snapshot().inventory.stone).toBe(3);
});


test('discard and manual demolition put recoverable items on the ground',()=>{
  const {sim,command,restoreStock}=fixture();
  restoreStock({wood:8,kiln:1,item_pipe:1,rail_track:1});
  expect(command({action:'drop',slot:0,itemId:'stone',amount:2})).toMatchObject({type:'reject'});
  expect(command({action:'drop',slot:0,itemId:'wood',amount:2}).type).toBe('ack');
  expect(sim.snapshot().inventory.wood).toBe(6);
  expect(sim.snapshot().drops?.[0]).toMatchObject({id:'0,0',stock:{wood:2}});
  const restored=new Simulation(world,undefined,{primitive:true});
  restored.restoreExpedition(sim.expeditionSave());
  restored.step();
  expect(restored.snapshot().inventory.wood).toBe(6);
  for(let tick=1;tick<2*TICK_RATE;tick++) restored.step();
  expect(restored.snapshot().inventory.wood).toBe(8);
  expect(command({action:'place',kind:'kiln',x:1,y:0,rotation:0}).type).toBe('ack');
  expect(command({action:'supply',entityId:'1,0',itemId:'wood',amount:2}).type).toBe('ack');
  expect(command({action:'remove',entityId:'1,0'}).type).toBe('ack');
  expect(command({action:'linkBuild',itemId:'item_pipe',x:1,y:0,rotation:1}).type).toBe('ack');
  expect(command({action:'linkRemove',itemId:'item_pipe',x:1,y:0,rotation:1}).type).toBe('ack');
  expect(command({action:'railBuild',x:1,y:0}).type).toBe('ack');
  expect(command({action:'railRemove',x:1,y:0}).type).toBe('ack');
  expect(sim.snapshot().inventory.kiln).toBeUndefined();
  expect(sim.snapshot().drops?.find(drop=>drop.id==='1,0')?.stock).toEqual({kiln:1,wood:2,item_pipe:1,rail_track:1});
  expect(command({action:'recover',entityId:'1,0'}).type).toBe('ack');
  expect(sim.snapshot().inventory).toMatchObject({wood:6,kiln:1,item_pipe:1,rail_track:1});
});
