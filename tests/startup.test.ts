import assert from 'node:assert/strict';
import { test } from 'vitest';
import { recipes } from '../packages/content/src/index.ts';
import { TICK_RATE, VERSION } from '../packages/protocol/src/index.ts';
import type { Action, MovementIntent } from '../packages/protocol/src/index.ts';
import { Simulation,applyResourceChange,containsTile,facilitySize,playerTile,UNITS_PER_TILE } from '../packages/simulation/src/index.ts';
import { createWorld } from '../packages/world/src/index.ts';
test('a fresh world reaches automatic steel delivery with gathered and crafted stock',()=>{
  const world=createWorld(285);
  const sim=new Simulation(world,undefined,{primitive:true});
  let seq=0;
  const cmd=(payload:Action)=>{
    const reply=sim.dispatch('operator',{v:VERSION,seq:++seq,type:'command',requestId:String(seq),payload});
    assert.equal(reply.type,'ack',JSON.stringify({payload,reply}));
  };
  const tick=(n:number)=>{for(let i=0;i<n;i++) sim.step();};
  const inventory=(id:string)=>sim.snapshot().inventory[id]??0;
  const movement=(x:MovementIntent['x'],y:MovementIntent['y'])=>assert.equal(sim.dispatch('operator',{v:VERSION,type:'input',seq:++seq,payload:{x,y,sprint:false}}).type,'ack');
  const now=()=>sim.snapshot().player!;
  type Step=readonly [MovementIntent['x'],MovementIntent['y']];
  const adjacent:readonly Step[]=[[1,0],[-1,0],[0,1],[0,-1]];
  const terrain=(x:number,y:number)=>applyResourceChange(world.tile(x,y),sim.resourceChanges().find(t=>t.x===x&&t.y===y));
  function walkNear(x:number,y:number,radius:number,except?:[number,number,number?,number?]) {
    const start=playerTile(now());
    const facilities=sim.snapshot().facilities??[];
    const queue=[{...start,path:[] as Step[]}];
    const seen=new Set([start.x+','+start.y]);
    for(const node of queue) {
      if(Math.hypot(node.x-x,node.y-y)<=radius&&!(except&&node.x>=except[0]&&node.x<except[0]+(except[2]??1)&&node.y>=except[1]&&node.y<except[1]+(except[3]??1))) {
        for(const [dx,dy] of node.path) {
          const player=now();
          const target=playerTile(player);
          const distance=dx?(target.x+dx+.5)*UNITS_PER_TILE-player.x:(target.y+dy+.5)*UNITS_PER_TILE-player.y;
          movement(dx,dy);
          tick(Math.round(Math.abs(distance)/176));
          movement(0,0);
        }
        return;
      }
      for(const [dx,dy] of adjacent) {
        const tx=node.x+dx,ty=node.y+dy,key=tx+','+ty;
        if(seen.has(key)||Math.abs(tx)>32||Math.abs(ty)>32) continue;
        seen.add(key);
        const tile=terrain(tx,ty);
        if(tile.terrain==='river'||tile.terrain==='lake'||tile.resource?.kind==='wood'||facilities.some(f=>containsTile(f,tx,ty))) continue;
        queue.push({x:tx,y:ty,path:[...node.path,[dx,dy]]});
      }
    }
    assert.fail('No path to '+x+','+y);
  }
  function gather(item:string,total:number) {
    const candidates=[];
    for(let y=-17;y<=17;y++) for(let x=-17;x<=17;x++) {
      const futureMine=item==='iron_ore'&&x>=-4&&x<=-3&&y>=8&&y<=9;
      if(!futureMine&&terrain(x,y).resource?.kind===item) candidates.push({x,y});
    }
    const standing=playerTile(now());
    candidates.sort((a,b)=>Math.hypot(a.x-standing.x,a.y-standing.y)-Math.hypot(b.x-standing.x,b.y-standing.y));
    for(const {x,y} of candidates) {
      if(inventory(item)>=total) break;
      if(sim.snapshot().facilities?.some(f=>containsTile(f,x,y))) continue;
      walkNear(x,y,1, [x,y]);
      while(inventory(item)<total&&terrain(x,y).resource?.kind===item) {
        cmd({action:'gather',x,y});tick(1);
      }
    }
    assert.ok(inventory(item)>=total, item+' '+inventory(item));
  }
  function craft(recipeId:string,amount:number) {
    const recipe=recipes.get(recipeId)!;
    cmd({action:'craft',recipeId,amount});
    tick(Math.ceil(recipe.seconds*TICK_RATE)*amount+5);
  }
  function place(kind:string,x:number,y:number) {
    const {width,height}=facilitySize(kind,0);
    walkNear(x,y,2,[x,y,width,height]);
    cmd({action:'place',kind,x,y,rotation:0});
  }
  const supply=(entityId:string,itemId:string,amount:number)=>cmd({action:'supply',entityId,itemId,amount});
  craft('stone_axe',1);
  craft('stone_pickaxe',1);
  craft('build_kiln',1);
  craft('build_furnace',1);
  place('kiln',1,0);
  place('furnace',-1,1);
  gather('wood',115);
  gather('iron_ore',96);
  gather('copper_ore',16);
  gather('coal',16);
  for(const [ore,total,recipe] of [['iron_ore',96,'iron'],['copper_ore',16,'copper']] as const) {
    for(let done=0;done<total;done+=48) {
      const count=Math.min(48,total-done);
      walkNear(1,0,2,[1,0]);
      supply('1,0','wood',count);
      tick(TICK_RATE*(count/2)*8+50);
      cmd({action:'unload',entityId:'1,0',itemId:'charcoal',amount:count/2});
      walkNear(-1,1,2,[-1,1]);
      cmd({action:'setRecipe',entityId:'-1,1',recipeId:recipe});
      supply('-1,1','charcoal',count/2);
      supply('-1,1',ore,count);
      tick(TICK_RATE*(count/2)*8+50);
      cmd({action:'unload',entityId:'-1,1',itemId:recipe+'_ingot',amount:count/2});
      if((sim.snapshot().survival?.hunger??100)<40&&inventory('food')) cmd({action:'eat'});
    }
  }
  craft('wire_hand',8);
  craft('generator_build',1);
  craft('build_coke_oven',1);
  craft('build_blast_furnace',1);
  craft('build_warehouse',1);
  craft('gear_hand',2);
  craft('mine_build',1);
  craft('pipe',4);
  craft('wire_build',3);
  place('generator',-8,8);
  place('coke_oven',-5,5);
  place('mine',-4,8);
  place('blast_furnace',-1,8);
  place('warehouse',3,8);
  for(const [x,y,rotation] of [[-3,5,1],[-2,5,2],[-2,6,2],[-2,7,2],[-2,8,1],[2,8,1]]) {
    walkNear(x,y,3);
    cmd({action:'linkBuild',itemId:'item_pipe',x,y,rotation});
  }
  for(const [x,y] of [[-6,7],[-5,7],[-5,8],[-5,9],[-5,10],[-4,10],[-3,10],[-2,10],[-1,10],[-1,11]]) {
    walkNear(x,y,3);
    cmd({action:'linkBuild',itemId:'power_line',x,y,rotation:0});
  }
  walkNear(-8,8,2,[-8,8]);
  supply('-8,8','coal',4);
  walkNear(-5,5,2,[-5,5]);
  supply('-5,5','coal',4);
  tick(1200);
  const final=sim.snapshot();
  assert.equal(final.facilities?.find(f=>f.kind==='mine')?.powerPPM,1000);
  assert.equal(final.facilities?.find(f=>f.kind==='warehouse')?.output.steel,2);
});
