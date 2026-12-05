import { describe, expect, it } from 'vitest';
import { addRailStation, addRailTrain, createRailway, isRailway, placeRailTile, railSignal, removeRailTile, setRailRoute, stepRailway } from '../packages/simulation/src/railway.ts';
import type { Railway, RailShipment } from '../packages/simulation/src/railway.ts';

function advance(railway:Railway, from:number, to:number):RailShipment[] {
  const shipments:RailShipment[]=[];
  for(let tick=from;tick<=to;tick++) shipments.push(...stepRailway(railway,tick));
  return shipments;
}

describe('railway',()=>{
  it('carries real stock over positive and negative chunk boundaries and preserves state across reload',()=>{
    const railway=createRailway();
    for(let x=-33;x<=33;x++) expect(placeRailTile(railway,x,0)).toBe(true);
    expect(addRailStation(railway,{id:'mine',x:-33,y:0})).toBe(true);
    expect(addRailStation(railway,{id:'mill',x:33,y:0})).toBe(true);
    railway.stations.mine.output.iron_ore=9;
    expect(addRailTrain(railway,{id:'freight',stationId:'mine',capacity:6,stops:[
      {stationId:'mine',load:{iron_ore:9}}, {stationId:'mill',unload:{iron_ore:9}},
    ]})).toBe(true);
    expect(advance(railway,1,25)).toEqual([]);
    expect(railway.stations.mine.output.iron_ore).toBe(3);
    expect(railway.trains.freight.cargo.iron_ore).toBe(6);
    const restored=JSON.parse(JSON.stringify(railway)) as Railway;
    const deliveries=advance(railway,26,150);
    expect(deliveries).toEqual(advance(restored,26,150));
    expect(railway).toEqual(restored);
    expect(deliveries).toEqual([expect.objectContaining({trainId:'freight',stationId:'mill',item:'iron_ore',amount:6})]);
    expect(railway.stations.mill.input.iron_ore).toBe(6);
  });

  it('rejects diagonal movement and honors directed track exits',()=>{
    const railway=createRailway();
    placeRailTile(railway,0,0,'origin',['east']);
    placeRailTile(railway,1,1);
    addRailStation(railway,{id:'origin',x:0,y:0});
    addRailStation(railway,{id:'goal',x:1,y:1});
    addRailTrain(railway,{id:'train',stationId:'origin',capacity:4,stops:[{stationId:'goal'}]});
    expect(advance(railway,1,4)).toEqual([]);
    expect(railway.trains.train.tile).toBe('0,0');
    placeRailTile(railway,0,1);
    advance(railway,5,8);
    expect(railway.trains.train.tile).toBe('0,0');
    placeRailTile(railway,1,0);
    advance(railway,9,16);
    expect(railway.trains.train.tile).toBe('1,1');
  });

  it('keeps a shared block exclusive and releases it after the first train exits',()=>{
    const railway=createRailway();
    placeRailTile(railway,0,0);
    placeRailTile(railway,0,2);
    for(let x=0;x<=3;x++) placeRailTile(railway,x,1,x<3?'bridge':undefined);
    placeRailTile(railway,2,2);
    addRailStation(railway,{id:'a',x:0,y:0});
    addRailStation(railway,{id:'b',x:0,y:2});
    addRailStation(railway,{id:'c',x:3,y:1});
    addRailStation(railway,{id:'d',x:2,y:2});
    addRailTrain(railway,{id:'train-b',stationId:'b',capacity:1,stops:[{stationId:'d'},{stationId:'b'}]});
    addRailTrain(railway,{id:'train-a',stationId:'a',capacity:1,stops:[{stationId:'c'},{stationId:'a'}]});
    stepRailway(railway,1);
    expect(railSignal(railway,1,1)).toBe('reserved');
    expect(removeRailTile(railway,0,1)).toBe(false);
    stepRailway(railway,2);
    expect(railSignal(railway,1,1)).toBe('occupied');
    expect(railway.trains['train-b'].tile).toBe('0,2');
    let bCrossed=false;
    for(let tick=3;tick<=24;tick++) {
      stepRailway(railway,tick);
      const a=railway.trains['train-a'];
      const b=railway.trains['train-b'];
      expect(railway.tiles[a.tile].blockId).not.toBe(railway.tiles[b.tile].blockId);
      bCrossed ||= b.tile==='2,2';
    }
    expect(bCrossed).toBe(true);
  });

  it('returns to its route after an unreserved track break is repaired',()=>{
    const railway=createRailway();
    for(let x=0;x<=4;x++) placeRailTile(railway,x,0);
    addRailStation(railway,{id:'west',x:0,y:0});
    addRailStation(railway,{id:'east',x:4,y:0});
    addRailTrain(railway,{id:'train',stationId:'west',capacity:1,stops:[{stationId:'east'}]});
    stepRailway(railway,1);
    expect(removeRailTile(railway,3,0)).toBe(true);
    advance(railway,2,8);
    expect(railway.trains.train.tile).toBe('0,0');
    expect(railSignal(railway,1,0)).toBe('clear');
    placeRailTile(railway,3,0);
    advance(railway,9,20);
    expect(railway.trains.train.tile).toBe('4,0');
  });

  it('preserves blocked cargo and emits one shipment per actual unload',()=>{
    const railway=createRailway();
    placeRailTile(railway,0,0);
    placeRailTile(railway,1,0);
    addRailStation(railway,{id:'mine',x:0,y:0});
    addRailStation(railway,{id:'mill',x:1,y:0});
    railway.stations.mine.output.iron_ore=5;
    railway.stations.mill.input.iron_ore=63;
    addRailTrain(railway,{id:'train',stationId:'mine',capacity:5,stops:[
      {stationId:'mine',load:{iron_ore:5}}, {stationId:'mill',unload:{iron_ore:5}},
    ]});
    const first=advance(railway,1,16);
    expect(first.map(({amount})=>amount)).toEqual([1]);
    expect(railway.trains.train.cargo).toEqual({iron_ore:4});
    railway.stations.mill.input.iron_ore-=4;
    const second=advance(railway,17,32);
    expect(second.map(({amount})=>amount)).toEqual([4]);
    expect(second[0].shipmentId).not.toBe(first[0].shipmentId);
    expect(railway.trains.train.cargo).toEqual({});
    expect(railway.stations.mill.input.iron_ore).toBe(64);
  });
});

it('breaks a head-on wait cycle using an unoccupied passing station',()=>{
  const railway=createRailway();
  for(let x=0;x<=6;x++) placeRailTile(railway,x,0);
  placeRailTile(railway,4,1);
  addRailStation(railway,{id:'west',x:0,y:0});
  addRailStation(railway,{id:'east',x:6,y:0});
  addRailStation(railway,{id:'siding',x:4,y:1});
  addRailTrain(railway,{id:'a',stationId:'west',capacity:1,stops:[{stationId:'east'}]});
  addRailTrain(railway,{id:'b',stationId:'east',capacity:1,stops:[{stationId:'west'}]});
  let yielded=false;
  for(let tick=1;tick<=30;tick++) {
    stepRailway(railway,tick);
    expect(railway.trains.a.tile).not.toBe(railway.trains.b.tile);
    yielded ||= railway.trains.b.tile==='4,1';
  }
  expect(yielded).toBe(true);
  expect(railway.trains.a.tile).toBe('6,0');
  expect(railway.trains.b.tile).toBe('0,0');
});

it('rejects saved railway states with overlapping trains or forged reservations',()=>{
  const railway=createRailway();
  for(let x=0;x<=3;x++) placeRailTile(railway,x,0);
  addRailStation(railway,{id:'west',x:0,y:0});
  addRailStation(railway,{id:'east',x:3,y:0});
  addRailTrain(railway,{id:'a',stationId:'west',capacity:1,stops:[{stationId:'east'}]});
  addRailTrain(railway,{id:'b',stationId:'east',capacity:1,stops:[{stationId:'west'}]});
  stepRailway(railway,1);
  expect(isRailway(JSON.parse(JSON.stringify(railway)))).toBe(true);
  const overlap=structuredClone(railway);
  overlap.trains.b.tile=overlap.trains.a.tile;
  expect(isRailway(overlap)).toBe(false);
  const forged=structuredClone(railway);
  forged.trains.a.reservedTile='3,0';
  expect(isRailway(forged)).toBe(false);
  const missingTrack=structuredClone(railway);
  delete missingTrack.tiles['1,0'];
  expect(isRailway(missingTrack)).toBe(false);
});

it('replaces a route atomically without moving the train or keeping its old reservation',()=>{
  const railway=createRailway();
  for(let x=-1;x<=1;x++) placeRailTile(railway,x,0);
  addRailStation(railway,{id:'west',x:-1,y:0});
  addRailStation(railway,{id:'depot',x:0,y:0});
  addRailStation(railway,{id:'east',x:1,y:0});
  addRailTrain(railway,{id:'train',stationId:'depot',capacity:1,stops:[{stationId:'east'}]});
  stepRailway(railway,1);
  expect(setRailRoute(railway,'train',[{stationId:'missing'}])).toBe(false);
  expect(railSignal(railway,1,0)).toBe('reserved');
  expect(setRailRoute(railway,'train',[{stationId:'west'}])).toBe(true);
  expect(railSignal(railway,1,0)).toBe('clear');
  expect(railway.trains.train.tile).toBe('0,0');
  advance(railway,2,4);
  expect(railway.trains.train.tile).toBe('-1,0');
});
