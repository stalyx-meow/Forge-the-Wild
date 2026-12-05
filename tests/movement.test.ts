import { expect, test } from 'vitest';
import { VERSION, parseMovementInput } from '../packages/protocol/src/index.js';
import { Simulation, UNITS_PER_TILE, playerTile } from '../packages/simulation/src/index.js';
import { createWorld, locateTile } from '../packages/world/src/index.js';

const intention = (x:number,y:number,sprint=false,seq=0)=>({
  v:VERSION, type:'input', seq, payload:{x,y,sprint},
});
const advance=(sim:Simulation,ticks:number)=>{for(let tick=0;tick<ticks;tick++) sim.step();};
const position=(sim:Simulation)=>sim.snapshot().player!;

test('only bounded and ordered movement intent from the operator is accepted',()=>{
  const sim=new Simulation(createWorld(285));
  const message=intention(1,0);
  expect(parseMovementInput(message)).toEqual(message);
  expect(parseMovementInput(intention(3,0))).toBeUndefined();
  expect(parseMovementInput({...message,payload:{...message.payload,position:[0,0]}})).toBeUndefined();
  expect(sim.dispatch('visitor',message)).toMatchObject({type:'reject',code:'NO_PERMISSION'});
  advance(sim,3);
  expect(position(sim).x).toBe(UNITS_PER_TILE/2);
  expect(sim.dispatch('operator',message)).toMatchObject({type:'ack'});
  advance(sim,3);
  expect(position(sim).x).toBeGreaterThan(UNITS_PER_TILE/2);
  expect(sim.dispatch('operator',intention(0,0,false,1))).toMatchObject({type:'ack'});
  expect(sim.dispatch('operator',message)).toMatchObject({type:'reject'});
  const stopped=position(sim).x;
  advance(sim,20);
  expect(position(sim).x).toBe(stopped);
});

test('walking and sprinting are deterministic, with normalized diagonal speed',()=>{
  const straight=new Simulation(createWorld(285)), diagonal=new Simulation(createWorld(285));
  const sprint=new Simulation(createWorld(285)), replay=new Simulation(createWorld(285));
  for(const [sim,input] of [[straight,intention(1,0)],[diagonal,intention(1,1)],[sprint,intention(1,0,true)],[replay,intention(1,1)]] as const) {
    sim.dispatch('operator',input);
    advance(sim,10);
  }
  const start=UNITS_PER_TILE/2;
  const ratio=Math.hypot(position(diagonal).x-start,position(diagonal).y-start)/(position(straight).x-start);
  expect(ratio).toBeCloseTo(1,2);
  expect(position(sprint).x).toBeGreaterThan(position(straight).x);
  expect(position(diagonal)).toEqual(position(replay));
});

test('moving west crosses the signed chunk boundary',()=>{
  const sim=new Simulation(createWorld(285));
  sim.dispatch('operator',intention(-1,0));
  advance(sim,10);
  const tile=playerTile(position(sim));
  expect(locateTile(tile.x,tile.y).cx).toBe(-1);
  expect(tile.y).toBe(0);
});

test('the collision body stops at the starter lake while allowing movement along the shore',()=>{
  const world=createWorld(285);
  const sim=new Simulation(world);
  sim.dispatch('operator',intention(1,0,true));
  advance(sim,100);
  const before=position(sim);
  expect(before.blocked).toBe(true);
  expect(before.moving).toBe(false);
  expect(playerTile(before)).toEqual({x:5,y:0});
  expect(world.tile(6,0).terrain).toBe('lake');
  sim.dispatch('operator',intention(1,1,false,1));
  advance(sim,5);
  expect(position(sim).x).toBe(before.x);
  expect(position(sim).y).toBeGreaterThan(before.y);
});

test('tree trunks and occupied structure tiles block the player',()=>{
  const world=createWorld(285);
  const sim=new Simulation(world,(x,y)=>x===-2 && y===0);
  sim.dispatch('operator',intention(-1,0,true));
  advance(sim,60);
  expect(playerTile(position(sim))).toEqual({x:-1,y:0});
  expect(position(sim).blocked).toBe(true);
  const grove=new Simulation(world);
  grove.dispatch('operator',intention(-1,0,true));
  advance(grove,28);
  grove.dispatch('operator',intention(0,-1,true,1));
  advance(grove,30);
  const standing=playerTile(position(grove));
  expect(position(grove).blocked).toBe(true);
  expect(world.tile(standing.x,standing.y).resource?.kind).not.toBe('wood');
});
