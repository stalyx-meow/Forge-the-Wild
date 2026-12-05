import { items, recipes } from '@ie/content';
import { TICK_RATE } from '@ie/protocol';
import type { Job, Production, Stack } from './index.ts';
import { UNITS_PER_TILE } from './movement.ts';
import type { MovementWorld, PlayerPosition } from './movement.ts';
import type { ResourceChange } from './resources.ts';
import { BUFFER_LIMIT, facilityId, facilitySize, isStock } from './facilities.ts';
import type { Facility, GroundDrop, Survival } from './facilities.ts';
import { isLinkItem,linkKinds,matchingLayer } from './networks.ts';
import type { Link } from './networks.ts';
import { isRailway } from './railway.ts';
import type { Railway,RailShipment } from './railway.ts';
import { isDefense } from './defense.ts';
import type { DefenseState } from './defense.ts';
import { isEconomy } from './freight.ts';
import type { EconomyState } from './economy.ts';
import { isRobotQueue } from './blueprints.ts';
import type { RobotQueue } from './blueprints.ts';
import { machines } from '@ie/content';

export interface ExpeditionSave {
  format:2; seed:number; worldVersion:number; tick:number;
  player:PlayerPosition; slots:(Stack|null)[]; queue:Job[]; production:Production[];
  enabled:Record<string,boolean>; deposits:ResourceChange[];
  facilities?:Facility[]; links?:Link[]; survival?:Survival; drops?:GroundDrop[]; railway?:Railway; defense?:DefenseState; robots?:RobotQueue; railEvents?:RailShipment[]; economy?:EconomyState;
}

const record=(value:unknown):value is Record<string,unknown>=>value!==null && typeof value==='object' && !Array.isArray(value);
const int=(value:unknown,min:number,max:number):value is number=>typeof value==='number' && Number.isSafeInteger(value) && value>=min && value<=max;
const maxTick=Number.MAX_SAFE_INTEGER-12001;
const tileMin=-0x80000000, tileMax=0x7fffffff;
const isSlot=(value:unknown):value is Stack|null=>value===null || record(value) && typeof value.id==='string' &&
  int(value.amount,1,items.get(value.id)?.stack??0);

function isJob(value:unknown):value is Job {
  if(!record(value) || typeof value.id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value.id) ||
     typeof value.recipeId!=='string' || !int(value.amount,1,99)) return false;
  const recipe=recipes.get(value.recipeId);
  if(!recipe || recipe.machine!=='workbench') return false;
  const duration=Math.ceil(recipe.seconds*TICK_RATE)*value.amount;
  return value.duration===duration && int(value.left,0,duration);
}

function isProduction(value:unknown,tick:number):value is Production {
  return record(value) && int(value.tick,0,tick) && typeof value.item==='string' && items.has(value.item) &&
    (value.source===undefined||value.source==='hand'||value.source==='plant') &&
    (value.teamId===undefined||typeof value.teamId==='string') && int(value.made,0,Number.MAX_SAFE_INTEGER) && int(value.used,0,Number.MAX_SAFE_INTEGER);
}

function validFacility(value:unknown):value is Facility {
  if(!record(value) || typeof value.kind!=='string' || !machines.has(value.kind) || !int(value.x,tileMin,tileMax) ||
     !int(value.y,tileMin,tileMax) || !int(value.rotation,0,3) || value.id!==facilityId(value.x,value.y) ||
     typeof value.enabled!=='boolean' || !isStock(value.input,BUFFER_LIMIT) || !isStock(value.output,BUFFER_LIMIT)) return false;
  const {width,height}=facilitySize(value.kind,value.rotation);
  if(value.x+width-1>tileMax || value.y+height-1>tileMax) return false;
  if(value.recipeId!==null && (typeof value.recipeId!=='string'||recipes.get(value.recipeId)?.machine!==value.kind)) return false;
  if(value.job===null) return true;
  if(!record(value.job) || typeof value.job.recipeId!=='string' || value.recipeId!==value.job.recipeId) return false;
  const recipe=recipes.get(value.job.recipeId)!;
  const duration=Math.ceil(recipe.seconds*TICK_RATE);
  const output=value.output;
  return value.job.duration===duration && int(value.job.left,1,duration) &&
    (value.job.carry===undefined||int(value.job.carry,0,999)) &&
    (value.job.heat===undefined||value.job.heat===['','heat_low','heat_medium','heat_high'][recipe.heatLevel]) &&
    Object.entries(recipe.outputs).every(([id,count])=>(output[id]??0)+count<=BUFFER_LIMIT);
}

function validDrop(value:unknown):value is GroundDrop {
  return record(value) && int(value.x,tileMin,tileMax) && int(value.y,tileMin,tileMax) &&
    value.id===facilityId(value.x,value.y) && (value.teamId===undefined||typeof value.teamId==='string') &&
    (value.pickupAt===undefined||int(value.pickupAt,0,Number.MAX_SAFE_INTEGER)) && isStock(value.stock,Number.MAX_SAFE_INTEGER);
}

function validSurvival(value:unknown):value is Survival {
  return record(value) && int(value.health,1,100) && int(value.hunger,0,100) && int(value.oxygen,0,100);
}

export function readExpedition(value:unknown,world:MovementWorld,enabledIds:string[]):ExpeditionSave {
  const invalid=()=>new Error('Invalid or incompatible expedition save');
  if(!record(value) || (value.format!==1 && value.format!==2) || value.seed!==world.seed || value.worldVersion!==world.version ||
     !int(value.tick,0,maxTick) || !record(value.player) || !Array.isArray(value.slots) ||
     !Array.isArray(value.queue) || !Array.isArray(value.production) || !Array.isArray(value.deposits) || !record(value.enabled)) throw invalid();
  const {player,slots,queue,production,deposits,enabled,tick}=value;
  if(slots.length!==24 || !Array.from(slots).every(isSlot) || queue.length>8 || !Array.from(queue).every(isJob) ||
     !Array.from(production).every(event=>isProduction(event,tick)) ||
     Object.keys(enabled).length!==enabledIds.length || !enabledIds.every(id=>typeof enabled[id]==='boolean')) throw invalid();
  if(new Set(queue.map(job=>job.id)).size!==queue.length) throw invalid();
  const {x,y,facingX,facingY}=player;
  if(!int(x,tileMin*UNITS_PER_TILE,(tileMax+1)*UNITS_PER_TILE-1) ||
     !int(y,tileMin*UNITS_PER_TILE,(tileMax+1)*UNITS_PER_TILE-1) || !int(facingX,-1,1) || !int(facingY,-1,1)) throw invalid();
  const changes:ResourceChange[]=[];
  const seen=new Set<string>();
  for(const change of deposits) {
    if(!record(change) || !int(change.x,tileMin,tileMax) || !int(change.y,tileMin,tileMax)) throw invalid();
    const id=`${change.x},${change.y}`;
    const base=world.tile(change.x,change.y).resource;
    if(seen.has(id) || !base || !int(change.amount,0,base.amount-1)) throw invalid();
    seen.add(id);
    const {regrowAt}=change;
    if((base.kind==='wood'||base.kind==='berries'||base.kind==='wheat_seed') && change.amount===0) {
      if(!int(regrowAt,0,maxTick+12000)) throw invalid();
      changes.push({x:change.x,y:change.y,amount:change.amount,regrowAt});
    } else {
      if(regrowAt!==undefined) throw invalid();
      changes.push({x:change.x,y:change.y,amount:change.amount});
    }
  }
  const {facilities,links,survival,drops,railway,defense,robots,railEvents,economy}=value;
  if(economy!==undefined&&(!isEconomy(economy)||economy.tick>tick)) throw invalid();
  if(railway!==undefined&&!isRailway(railway)) throw invalid();
  if(defense!==undefined&&!isDefense(defense)) throw invalid();
  if(robots!==undefined&&!isRobotQueue(robots)) throw invalid();
  if(railEvents!==undefined&&(!Array.isArray(railEvents)||railEvents.length>80||!Array.from(railEvents).every(event=>
    record(event)&&typeof event.shipmentId==='string'&&typeof event.trainId==='string'&&typeof event.stationId==='string'&&
    typeof event.item==='string'&&items.has(event.item)&&int(event.amount,1,64)&&int(event.tick,0,tick)))) throw invalid();
  if(facilities!==undefined && (!Array.isArray(facilities)||!Array.from(facilities).every(validFacility))) throw invalid();
  if(links!==undefined && (!Array.isArray(links)||!Array.from(links).every(link=>record(link) &&
      typeof link.item==='string'&&isLinkItem(link.item)&&int(link.x,tileMin,tileMax)&&int(link.y,tileMin,tileMax)&&int(link.rotation,0,3)&&
      isStock(link.stock,8)&&Object.keys(link.stock).every(item=>matchingLayer(linkKinds[link.item as Link['item']],item))&&
      Object.values(link.stock).reduce((sum,count)=>sum+count,0)<=8))) throw invalid();
  if(survival!==undefined && !validSurvival(survival)) throw invalid();
  if(drops!==undefined && (!Array.isArray(drops)||!Array.from(drops).every(validDrop))) throw invalid();
  const occupied=new Set<string>();
  for(const facility of facilities??[]) {
    const {width,height}=facilitySize(facility.kind,facility.rotation);
    for(let y=facility.y;y<facility.y+height;y++) for(let x=facility.x;x<facility.x+width;x++) {
      const key=facilityId(x,y);
      const tile=world.tile(x,y);
      if(occupied.has(key) || tile.terrain==='lake' || tile.terrain==='river') throw invalid();
      occupied.add(key);
    }
  }
  return {format:2,seed:world.seed,worldVersion:world.version,tick,slots,queue,production:production as Production[],
    facilities,links,survival,drops,railway,defense,robots,railEvents,economy,
    enabled:enabled as Record<string,boolean>,deposits:changes,
    player:{x,y,facingX:facingX as PlayerPosition['facingX'],facingY:facingY as PlayerPosition['facingY'],
      moving:false,blocked:false,sprinting:false}};
}
