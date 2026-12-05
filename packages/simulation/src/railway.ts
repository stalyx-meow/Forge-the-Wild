import { addStock, amountIn, BUFFER_LIMIT, isStock } from './facilities.ts';
import type { Stock } from './facilities.ts';

const STEPS={north:[0,-1],east:[1,0],south:[0,1],west:[-1,0]} as const;
export type RailDirection=keyof typeof STEPS;
export type RailSignal='clear'|'reserved'|'occupied';

export interface RailTile {x:number;y:number;blockId:string;exits:RailDirection[];teamId?:string}
export interface RailStation {id:string;x:number;y:number;input:Stock;output:Stock}
export interface RailStop {stationId:string;load?:Stock;unload?:Stock}
interface RailTrainConfig {id:string;stationId:string;capacity:number;stops:readonly RailStop[]}
export interface RailTrain {
  id:string;tile:string;capacity:number;cargo:Stock;marketLoad?:number;stops:RailStop[];stopIndex:number;
  path:string[];pathVersion:number;reservedTile:string|null;waited:number;yielding:boolean;
}
export interface RailShipment {
  shipmentId:string;tick:number;trainId:string;stationId:string;item:string;amount:number;
}
export interface Railway {
  tiles:Record<string,RailTile>;stations:Record<string,RailStation>;trains:Record<string,RailTrain>;
  topologyVersion:number;nextShipment:number;
}

const DIRECTIONS=Object.keys(STEPS) as RailDirection[];
const WAIT_TICKS=8;
const tileId=(x:number,y:number)=>`${x},${y}`;
const stableOrder=(a:string,b:string)=>a<b?-1:a>b?1:0;
const validId=(id:unknown):id is string=>typeof id==='string' && id.length>0 && !Object.hasOwn(Object.prototype,id) && id!=='prototype';
const byId=<T extends {id:string}>(a:T,b:T)=>stableOrder(a.id,b.id);
const isRecord=(value:unknown)=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isInteger=(value:number,min=0)=>Number.isSafeInteger(value)&&value>=min;

function validStops(railway:Railway,stops:readonly RailStop[]) {
  return Array.isArray(stops)&&stops.length>0&&stops.every(stop=>isRecord(stop)&&
    validId(stop.stationId)&&Object.hasOwn(railway.stations,stop.stationId)&&
    (stop.load===undefined||isStock(stop.load,Number.MAX_SAFE_INTEGER))&&
    (stop.unload===undefined||isStock(stop.unload,Number.MAX_SAFE_INTEGER)));
}

export function createRailway():Railway {
  return {tiles:{},stations:{},trains:{},topologyVersion:0,nextShipment:1};
}

export function placeRailTile(railway:Railway,x:number,y:number,blockId=tileId(x,y),exits:readonly RailDirection[]=DIRECTIONS,teamId?:string) {
  const id=tileId(x,y);
  if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||railway.tiles[id]||!validId(blockId)||!exits.length||
    exits.some(direction=>!Object.hasOwn(STEPS,direction))||railBlockSignal(railway,blockId)!=='clear') return false;
  railway.tiles[id]={x,y,blockId,teamId,exits:DIRECTIONS.filter(direction=>exits.includes(direction))};
  railway.topologyVersion++;
  return true;
}

export function removeRailTile(railway:Railway,x:number,y:number) {
  const id=tileId(x,y);
  if(railSignal(railway,x,y)!=='clear'||Object.values(railway.stations).some(station=>station.x===x&&station.y===y)) return false;
  delete railway.tiles[id];
  railway.topologyVersion++;
  return true;
}

export function addRailStation(railway:Railway,station:Pick<RailStation,'id'|'x'|'y'>) {
  const {id,x,y}=station;
  if(!validId(id)||railway.stations[id]||!railway.tiles[tileId(x,y)]||
    Object.values(railway.stations).some(other=>other.x===x&&other.y===y)) return false;
  railway.stations[id]={id,x,y,input:{},output:{}};
  return true;
}

export function addRailTrain(railway:Railway,config:RailTrainConfig) {
  const {id,stationId,capacity,stops}=config;
  if(!validId(id)||railway.trains[id]||!validId(stationId)||!railway.stations[stationId]||
    !isInteger(capacity,1)||!validStops(railway,stops)) return false;
  const {x,y}=railway.stations[stationId];
  if(railSignal(railway,x,y)!=='clear') return false;
  railway.trains[id]={id,tile:tileId(x,y),capacity,cargo:{},stops:structuredClone([...stops]),stopIndex:0,
    path:[],pathVersion:-1,reservedTile:null,waited:0,yielding:false};
  return true;
}

export function setRailRoute(railway:Railway,trainId:string,stops:readonly RailStop[]) {
  if(!Object.hasOwn(railway.trains,trainId)||!validStops(railway,stops)) return false;
  const train=railway.trains[trainId];
  train.stops=structuredClone([...stops]);
  train.stopIndex=0;
  resetPath(train);
  train.pathVersion=-1;
  return true;
}

function railBlockSignal(railway:Railway,blockId:string):RailSignal {
  let reserved=false;
  for(const train of Object.values(railway.trains)) {
    if(railway.tiles[train.tile].blockId===blockId) return 'occupied';
    reserved ||= train.reservedTile!==null && railway.tiles[train.reservedTile].blockId===blockId;
  }
  return reserved?'reserved':'clear';
}

export function railSignal(railway:Railway,x:number,y:number):RailSignal|undefined {
  const tile=railway.tiles[tileId(x,y)];
  return tile && railBlockSignal(railway,tile.blockId);
}

export function isRailway(value:unknown):value is Railway {
  if(!isRecord(value)) return false;
  const railway=value as Railway;
  const {tiles,stations,trains,topologyVersion,nextShipment}=railway;
  if(!isRecord(tiles)||!isRecord(stations)||!isRecord(trains)||!isInteger(topologyVersion)||!isInteger(nextShipment,1)) return false;
  for(const [key,tile] of Object.entries(tiles)) {
    if(!isRecord(tile)||!Number.isSafeInteger(tile.x)||!Number.isSafeInteger(tile.y)||key!==tileId(tile.x,tile.y)||
      !validId(tile.blockId)||(tile.teamId!==undefined&&!validId(tile.teamId))||!Array.isArray(tile.exits)||!tile.exits.length||
      tile.exits.some(direction=>!Object.hasOwn(STEPS,direction))||new Set(tile.exits).size!==tile.exits.length) return false;
  }
  const stationTiles=new Set<string>();
  for(const [key,station] of Object.entries(stations)) {
    if(!isRecord(station)||!validId(key)||station.id!==key||!Number.isSafeInteger(station.x)||!Number.isSafeInteger(station.y)||
      !isStock(station.input,BUFFER_LIMIT)||!isStock(station.output,BUFFER_LIMIT)) return false;
    const tile=tileId(station.x,station.y);
    if(!Object.hasOwn(tiles,tile)||stationTiles.has(tile)) return false;
    stationTiles.add(tile);
  }
  const owners=new Map<string,string>();
  const claim=(tile:string,train:string)=>{
    if(typeof tile!=='string'||!Object.hasOwn(tiles,tile)) return false;
    const {blockId}=tiles[tile];
    if(owners.has(blockId)&&owners.get(blockId)!==train) return false;
    owners.set(blockId,train);
    return true;
  };
  for(const [key,train] of Object.entries(trains)) {
    if(!isRecord(train)||!validId(key)||train.id!==key||!isInteger(train.capacity,1)||!isStock(train.cargo,train.capacity)||
      Object.values(train.cargo).reduce((sum,count)=>sum+count,0)>train.capacity||
      !validStops(railway,train.stops)||!isInteger(train.stopIndex)||train.stopIndex>=train.stops.length||
      !isInteger(train.pathVersion,-1)||train.pathVersion>topologyVersion||!Array.isArray(train.path)||
      train.path.some(tile=>typeof tile!=='string')||!isInteger(train.waited)||typeof train.yielding!=='boolean'||
      !claim(train.tile,key)) return false;
    if(train.reservedTile!==null&&
      (train.reservedTile!==train.path[0]||!claim(train.reservedTile,key))) return false;
    if(train.pathVersion!==topologyVersion) continue;
    let previous=tiles[train.tile];
    for(const key of train.path) {
      if(!Object.hasOwn(tiles,key)||!previous.exits.some(exit=>{
        const [dx,dy]=STEPS[exit];
        return tileId(previous.x+dx,previous.y+dy)===key;
      })) return false;
      previous=tiles[key];
    }
    const target=tileId(previous.x,previous.y);
    if(train.path.length>0&&(train.yielding?!stationTiles.has(target):target!==destination(railway,train))) return false;
  }
  return true;
}

function findPath(railway:Railway,start:string,end:string,allowed:(tile:RailTile)=>boolean):string[]|undefined {
  const target=railway.tiles[end];
  const estimate=(tile:RailTile)=>Math.abs(tile.x-target.x)+Math.abs(tile.y-target.y);
  const open=new Set([start]);
  const distance=new Map([[start,0]]);
  const parent=new Map<string,string>();
  while(open.size>0) {
    let current='';
    let score=Infinity;
    for(const id of open) {
      const candidate=distance.get(id)!+estimate(railway.tiles[id]);
      if(candidate<score||(candidate===score&&stableOrder(id,current)<0)) {
        score=candidate;
        current=id;
      }
    }
    if(current===end) {
      const path:string[]=[];
      for(let tile=end;tile!==start;tile=parent.get(tile)!) path.push(tile);
      return path.reverse();
    }
    open.delete(current);
    const {x,y,exits}=railway.tiles[current];
    const nextDistance=distance.get(current)!+1;
    for(const direction of exits) {
      const [dx,dy]=STEPS[direction];
      const next=tileId(x+dx,y+dy);
      const tile=railway.tiles[next];
      if(!tile||!allowed(tile)||nextDistance>=(distance.get(next)??Infinity)) continue;
      distance.set(next,nextDistance);
      parent.set(next,current);
      open.add(next);
    }
  }
  return undefined;
}

function serviceStop(railway:Railway,train:RailTrain,tick:number,shipments:RailShipment[]) {
  const {stationId,unload={},load={}}=train.stops[train.stopIndex];
  const station=railway.stations[stationId];
  for(const item of Object.keys(unload).sort()) {
    const amount=Math.min(unload[item],amountIn(train.cargo,item),BUFFER_LIMIT-amountIn(station.input,item));
    if(amount<=0) continue;
    addStock(train.cargo,item,-amount);
    addStock(station.input,item,amount);
    shipments.push({shipmentId:`rail-${railway.nextShipment++}`,tick,trainId:train.id,stationId,item,amount});
  }
  let space=train.capacity-(train.marketLoad??0)-Object.values(train.cargo).reduce((sum,count)=>sum+count,0);
  for(const item of Object.keys(load).sort()) {
    const amount=Math.min(load[item],amountIn(station.output,item),space);
    if(amount<=0) continue;
    addStock(station.output,item,-amount);
    addStock(train.cargo,item,amount);
    space-=amount;
  }
  train.stopIndex=(train.stopIndex+1)%train.stops.length;
  train.pathVersion=-1;
}

function destination(railway:Railway,train:RailTrain) {
  const {x,y}=railway.stations[train.stops[train.stopIndex].stationId];
  return tileId(x,y);
}

function recover(railway:Railway,train:RailTrain,available:(tile:RailTile)=>boolean,inCycle:boolean) {
  const alternate=findPath(railway,train.tile,destination(railway,train),available);
  if(alternate?.length) {
    train.path=alternate;
    train.yielding=false;
    return true;
  }
  if(!inCycle) return false;
  // Prefer the shortest reachable station outside the contested blocks.
  let retreat:string[]|undefined;
  for(const station of Object.values(railway.stations).sort(byId)) {
    const target=tileId(station.x,station.y);
    if(target===train.tile || railway.tiles[target].blockId===railway.tiles[train.tile].blockId) continue;
    const candidate=findPath(railway,train.tile,target,available);
    if(candidate?.length&&(!retreat||candidate.length<retreat.length)) retreat=candidate;
  }
  if(!retreat) return false;
  train.path=retreat;
  train.yielding=true;
  return true;
}

function waitCycles(waiting:Map<string,string>) {
  const handled=new Set<string>();
  const cycles:string[][]=[];
  for(const id of waiting.keys()) {
    const chain=new Set<string>();
    let next:string|undefined=id;
    while(next&&!handled.has(next)&&!chain.has(next)) {
      chain.add(next);
      next=waiting.get(next);
    }
    if(next&&chain.has(next)) cycles.push([...chain].slice([...chain].indexOf(next)).sort(stableOrder));
    for(const train of chain) handled.add(train);
  }
  return cycles;
}

function resetPath(train:RailTrain) {
  train.path=[];
  train.reservedTile=null;
  train.yielding=false;
  train.waited=0;
}

export function stepRailway(railway:Railway,tick:number):RailShipment[] {
  const trains=Object.values(railway.trains).sort(byId);
  const shipments:RailShipment[]=[];
  const owners=new Map<string,string>();
  for(const train of trains) {
    if(train.pathVersion!==railway.topologyVersion) resetPath(train);
    if(train.reservedTile) {
      train.tile=train.reservedTile;
      train.path.shift();
      train.reservedTile=null;
    }
    owners.set(railway.tiles[train.tile].blockId,train.id);
  }
  const waiting=new Map<string,string>();
  const reserve=(train:RailTrain)=>{
    const next=train.path[0];
    if(!next) return;
    const block=railway.tiles[next].blockId;
    const owner=owners.get(block);
    if(owner&&owner!==train.id) {
      train.waited++;
      waiting.set(train.id,owner);
      return;
    }
    train.reservedTile=next;
    owners.set(block,train.id);
    train.waited=0;
  };
  // Claims established this tick are consumed on the next tick.
  // The longest wait wins, with a stable ID tie break.
  for(const train of trains.sort((a,b)=>b.waited-a.waited||byId(a,b))) {
    const target=destination(railway,train);
    if(train.yielding&&train.path.length===0) {
      train.yielding=false;
      train.pathVersion=-1;
      train.waited=WAIT_TICKS;
    }
    if(!train.yielding&&target===train.tile) {
      serviceStop(railway,train,tick,shipments);
      continue;
    }
    if(train.pathVersion!==railway.topologyVersion) {
      train.path=findPath(railway,train.tile,target,()=>true)??[];
      train.pathVersion=railway.topologyVersion;
    }
    reserve(train);
  }
  const cyclic=new Set<string>();
  const tryRecover=(id:string,inCycle:boolean)=>{
    const train=railway.trains[id];
    const available=({blockId}:RailTile)=>!owners.has(blockId)||owners.get(blockId)===id;
    if(!recover(railway,train,available,inCycle)) return false;
    reserve(train);
    return true;
  };
  for(const cycle of waitCycles(waiting)) {
    for(const id of cycle) cyclic.add(id);
    // One train changes course per cycle, so competitors cannot both yield.
    cycle.reverse().some(id=>tryRecover(id,true));
  }
  for(const id of waiting.keys()) {
    const train=railway.trains[id];
    if(!cyclic.has(id)&&train.waited%WAIT_TICKS===0) tryRecover(id,false);
  }
  return shipments;
}
