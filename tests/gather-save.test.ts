import { expect,test } from 'vitest';
import { createWorld } from '../packages/world/src/index.js';
import { Simulation,playerTile } from '../packages/simulation/src/index.js';
import { VERSION } from '../packages/protocol/src/index.js';

const world=createWorld(285);
const walk=(sim:Simulation,x:number,y:number,ticks:number,seq:number)=>{
  expect(sim.dispatch('operator',{v:VERSION,type:'input',seq,payload:{x,y,sprint:false}}).type).toBe('ack');
  for(let n=0;n<ticks;n++) sim.step();
};
const gather=(seq:number,x=-7,y=3)=>({
  v:VERSION,type:'command',seq,requestId:`gather-${seq}`,payload:{action:'gather',x,y},
});
const pickup=(seq:number,entityId='-7,3')=>({
  v:VERSION,type:'command',seq,requestId:`pickup-${seq}`,payload:{action:'recover',entityId},
});
function arrive(sim:Simulation) {
  walk(sim,-1,0,40,0);
  walk(sim,0,1,18,1);
  walk(sim,0,0,1,2);
  expect(playerTile(sim.snapshot().player!)).toEqual({x:-7,y:3});
}

test('collection preserves the deposit and ground stock until nearby pickup',()=>{
  const sim=new Simulation(world);
  expect(sim.dispatch('visitor',gather(1))).toMatchObject({code:'NO_PERMISSION'});
  expect(sim.dispatch('operator',gather(2))).toMatchObject({code:'OUT_OF_RANGE'});
  arrive(sim);
  const old=world.tile(-7,3).resource!.amount;
  expect(sim.dispatch('operator',gather(3)).type).toBe('ack');
  const same=sim.dispatch('operator',gather(3));
  expect(same.type).toBe('ack');
  expect(sim.snapshot().inventory.stone).toBe(32);
  expect(sim.snapshot().drops?.[0].stock.stone).toBe(4);
  expect(sim.resourceChanges()).toEqual([{x:-7,y:3,amount:old-4}]);
  for(let i=4;i<18;i++) sim.dispatch('operator',gather(i));
  expect(sim.snapshot().drops?.[0].stock.stone).toBe(old);
  sim.step();
  expect(sim.snapshot().inventory.stone).toBe(32+old);
  expect(sim.snapshot().drops).toEqual([]);
  expect(sim.resourceChanges()).toEqual([{x:-7,y:3,amount:0}]);
  expect(sim.dispatch('operator',gather(20))).toMatchObject({code:'INSUFFICIENT'});
});

test('restore preserves signed position, inventory, resource depletion, and version',()=>{
  const sim=new Simulation(world);
  arrive(sim);
  sim.dispatch('operator',gather(4));
  const save=sim.expeditionSave();
  const restored=new Simulation(world);
  restored.restoreExpedition(JSON.parse(JSON.stringify(save)));
  expect(restored.snapshot()).toEqual(sim.snapshot());
  expect(restored.resourceChanges()).toEqual(sim.resourceChanges());
  const before=restored.expeditionSave();
  expect(()=>restored.restoreExpedition({...save,worldVersion:99})).toThrow();
  expect(()=>restored.restoreExpedition({...save,slots:Array(24)})).toThrow();
  expect(()=>restored.restoreExpedition({...save,deposits:[{x:-7,y:3,amount:9999}]})).toThrow();
  expect(restored.expeditionSave()).toEqual(before);
  expect(()=>new Simulation(createWorld(1)).restoreExpedition(save)).toThrow();
});

test('full backpacks can still gather and leave any uncollected amounts on the ground',()=>{
  const sim=new Simulation(world);
  arrive(sim);
  const save=sim.expeditionSave();
  const slots=Array.from({length:24},()=>({id:'stone',amount:100}));
  sim.restoreExpedition({...save,slots});
  expect(sim.dispatch('operator',gather(4)).type).toBe('ack');
  expect(sim.dispatch('operator',pickup(5))).toMatchObject({code:'CONFLICT'});
  expect(sim.snapshot().drops?.[0].stock.stone).toBe(4);
  slots[0].amount=99;
  sim.restoreExpedition({...sim.expeditionSave(),slots});
  sim.step();
  expect(sim.snapshot().inventory.stone).toBe(2400);
  expect(sim.snapshot().drops?.[0].stock.stone).toBe(3);
});

test('depleted wood regenerates on simulated time',()=>{
  const sim=new Simulation(world);
  walk(sim,-1,0,46,0);
  walk(sim,0,-1,31,1);
  walk(sim,0,0,1,2);
  const coords={x:-8,y:-4};
  const tree=world.tile(coords.x,coords.y).resource!;
  expect(tree.kind).toBe('wood');
  for(let i=0;i<Math.ceil(tree.amount/4);i++) sim.dispatch('operator',gather(8+i,coords.x,coords.y));
  const cut=sim.resourceChanges().find(change=>change.x===coords.x&&change.y===coords.y);
  expect(cut).toMatchObject({...coords,amount:0});
  expect(cut?.regrowAt).toBeGreaterThan(sim.snapshotTick);
  const restored=new Simulation(world);
  restored.restoreExpedition(sim.expeditionSave());
  while(restored.snapshotTick<=cut!.regrowAt!) restored.step();
  expect(restored.resourceChanges()).toEqual([]);
});

test('a restored manufacturing queue completes once and blocked save coordinates are rejected',()=>{
  const sim=new Simulation(world);
  const craft={v:VERSION,type:'command',seq:0,requestId:'queued-work',payload:{action:'craft',recipeId:'planks',amount:1}};
  sim.dispatch('operator',craft);
  for(let n=0;n<20;n++) sim.step();
  const save=sim.expeditionSave();
  const restored=new Simulation(world);
  expect(()=>restored.restoreExpedition({...save,player:{...save.player,x:9*1024+512,y:1024+512}})).toThrow('obstructed');
  restored.restoreExpedition(save);
  for(let n=0;n<40;n++) {sim.step();restored.step();}
  expect(restored.snapshot()).toEqual(sim.snapshot());
  expect(restored.snapshot().inventory.plank).toBe(14);
});

test('occupied tree regrowth retry is part of saved simulation time',()=>{
  let covered=false;
  const sim=new Simulation(world,(x,y)=>covered && x===-8 && y===-4);
  walk(sim,-1,0,46,0);
  walk(sim,0,-1,31,1);
  walk(sim,0,0,1,2);
  const count=world.tile(-8,-4).resource!.amount;
  for(let i=0;i<Math.ceil(count/4);i++) sim.dispatch('operator',gather(25+i,-8,-4));
  const due=sim.resourceChanges()[0].regrowAt!;
  covered=true;
  while(sim.snapshotTick<due) sim.step();
  const deferred=sim.resourceChanges()[0].regrowAt!;
  expect(deferred).toBeGreaterThan(due);
  const restored=new Simulation(world);
  restored.restoreExpedition(sim.expeditionSave());
  covered=false;
  for(let tick=due;tick<deferred;tick++) {
    expect(restored.resourceChanges()).toEqual(sim.resourceChanges());
    expect(restored.resourceChanges()).toHaveLength(1);
    restored.step();
    sim.step();
  }
  expect(restored.resourceChanges()).toEqual([]);
  expect(sim.resourceChanges()).toEqual([]);
});

test('legacy save keeps the old generator and migrates to the current format',()=>{
  const legacy=createWorld(285,1);
  const before=new Simulation(legacy);
  arrive(before);
  before.dispatch('operator',gather(1));
  const original=before.expeditionSave();
  const restored=new Simulation(legacy,undefined,{primitive:true});
  restored.restoreExpedition({...original,format:1});
  const saved=restored.expeditionSave();
  expect(saved.format).toBe(2);
  expect(saved.worldVersion).toBe(1);
  expect(saved.slots).toEqual(original.slots);
  expect(saved.deposits).toEqual(original.deposits);
  expect(saved.facilities).toEqual([]);
});
