import { TICK_RATE } from '@ie/protocol';
import { addStock, amountIn } from './facilities.ts';
import type { Stock } from './facilities.ts';

export interface DefenseFacility {
  id:string;kind:string;x:number;y:number;width:number;height:number;enabled:boolean;input:Stock;teamId?:string;
}
export interface DefenseConfig {
  enabled:boolean;intervalTicks:number;difficulty:number;safeRadius:number;seed:number;
  ammoItem:string;repairItem:string;
}
export interface DefenseCreature {id:string;teamId:string;x:number;y:number;health:number}
export interface DefenseState {
  config:DefenseConfig;wave:number;nextCreature:number;
  health:Record<string,number>;creatures:Record<string,DefenseCreature>;
}
export type DefenseEvent=
  | {kind:'wave';tick:number;wave:number;teamId:string;count:number}
  | {kind:'fired'|'defeated';tick:number;facilityId:string;creatureId:string}
  | {kind:'damaged'|'destroyed'|'repaired';tick:number;facilityId:string;amount:number;health:number};

type Point={x:number;y:number};
type Blocked=(x:number,y:number)=>boolean;
const DIRECTIONS=[{x:0,y:-1},{x:1,y:0},{x:0,y:1},{x:-1,y:0}];
const DEFAULT_CONFIG:DefenseConfig={enabled:true,intervalTicks:20*60*TICK_RATE,difficulty:1,safeRadius:4,seed:0,
  ammoItem:'turret_ammo',repairItem:'repair_kit'};
const team=(facility:DefenseFacility)=>facility.teamId??'local';
const tile=(point:Point)=>`${point.x},${point.y}`;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const byId=<T extends {id:string}>(a:T,b:T)=>compare(a.id,b.id);

export function createDefense(config:Partial<DefenseConfig>={}):DefenseState {
  const settings={...DEFAULT_CONFIG,...config};
  if(!Number.isSafeInteger(settings.intervalTicks)||settings.intervalTicks<1||
    !Number.isSafeInteger(settings.difficulty)||settings.difficulty<1||settings.difficulty>20||
    !Number.isSafeInteger(settings.safeRadius)||settings.safeRadius<0||!Number.isSafeInteger(settings.seed)||
    !settings.ammoItem||!settings.repairItem) throw new RangeError('Invalid defense configuration');
  return {config:settings,wave:0,nextCreature:1,health:{},creatures:{}};
}

export const WALL_DURABILITY=30;
export const hasDurability=(kind:string)=>kind==='wall';
export function defenseHealth(defense:DefenseState,facility:Pick<DefenseFacility,'id'|'kind'>) {
  return hasDurability(facility.kind)?defense.health[facility.id]??WALL_DURABILITY:Infinity;
}

function distance(point:Point,facility:DefenseFacility) {
  return Math.max(facility.x-point.x,point.x-facility.x-facility.width+1,0)+
    Math.max(facility.y-point.y,point.y-facility.y-facility.height+1,0);
}

function isSafe(point:Point,radius:number) {
  return Math.abs(point.x)+Math.abs(point.y)<=radius;
}

function spawnWave(defense:DefenseState,tick:number,targets:DefenseFacility[],blocked:Blocked,events:DefenseEvent[]) {
  if(!defense.config.enabled||tick<=0||tick%defense.config.intervalTicks!==0) return;
  const groups=new Map<string,DefenseFacility[]>();
  for(const target of targets) {
    const id=team(target);
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id)!.push(target);
  }
  if(groups.size===0) return;
  defense.wave++;
  const occupied=new Set(Object.values(defense.creatures).map(tile));
  for(const [teamId,facilities] of [...groups].sort(([a],[b])=>compare(a,b))) {
    const base=facilities[0];
    const desired=Math.min(20,Math.ceil(facilities.length/4)*defense.config.difficulty);
    const candidates:Point[]=[];
    for(let dx=-6;dx<=6;dx++) for(let dy=-6;dy<=6;dy++) {
      if(Math.abs(dx)+Math.abs(dy)===6) candidates.push({x:base.x+dx,y:base.y+dy});
    }
    const mixed=(Math.imul(defense.config.seed|0,0x9e3779b1)+Math.imul(defense.wave,0x85ebca6b))>>>0;
    let count=0;
    for(let offset=0;offset<candidates.length&&count<desired;offset++) {
      const point=candidates[(mixed+offset)%candidates.length];
      if(occupied.has(tile(point))||blocked(point.x,point.y)) continue;
      const id="creature-"+defense.nextCreature++;
      defense.creatures[id]={id,teamId,x:point.x,y:point.y,health:12};
      occupied.add(tile(point));
      count++;
    }
    if(count>0) events.push({kind:'wave',tick,wave:defense.wave,teamId,count});
  }
}

function operateTurrets(defense:DefenseState,tick:number,facilities:DefenseFacility[],events:DefenseEvent[]) {
  if(tick%8!==0) return;
  const creatures=Object.values(defense.creatures).sort(byId);
  for(const facility of facilities) {
    if(facility.kind!=='turret'||!facility.enabled||
      amountIn(facility.input,defense.config.ammoItem)<=0) continue;
    let target:DefenseCreature|undefined;
    let range=9;
    for(const creature of creatures) {
      const separation=distance(creature,facility);
      if(creature.teamId!==team(facility)||creature.health<=0||separation>=range) continue;
      target=creature;
      range=separation;
    }
    if(!target) continue;
    addStock(facility.input,defense.config.ammoItem,-1);
    target.health-=6;
    events.push({kind:'fired',tick,facilityId:facility.id,creatureId:target.id});
    if(target.health>0) continue;
    delete defense.creatures[target.id];
    events.push({kind:'defeated',tick,facilityId:facility.id,creatureId:target.id});
  }
}

function approach(creature:DefenseCreature,target:DefenseFacility,blocked:Blocked):Point|undefined {
  const visited=new Set([tile(creature)]);
  const queue:{point:Point;first:Point}[]=[];
  const visit=(from:Point,first?:Point)=>{
    for(const dir of DIRECTIONS) {
      const point={x:from.x+dir.x,y:from.y+dir.y};
      const key=tile(point);
      if(visited.has(key)||blocked(point.x,point.y)) continue;
      visited.add(key);
      queue.push({point,first:first??point});
    }
  };
  visit(creature);
  let progress=distance(creature,target);
  let next:Point|undefined;
  // Consider a bounded detour to route around a few blocked tiles.
  for(let index=0;index<queue.length&&index<96;index++) {
    const {point,first}=queue[index];
    const separation=distance(point,target);
    if(separation===1) return first;
    if(separation<progress) {
      progress=separation;
      next=first;
    }
    visit(point,first);
  }
  return next;
}

function creaturesAct(defense:DefenseState,tick:number,targets:DefenseFacility[],blocked:Blocked,events:DefenseEvent[]) {
  if(tick%4!==0) return;
  const creatures=Object.values(defense.creatures).sort(byId);
  const occupied=new Set(creatures.map(tile));
  for(const creature of creatures) {
    let target:DefenseFacility|undefined;
    let closest=Infinity;
    for(const facility of targets) {
      if(team(facility)!==creature.teamId||defenseHealth(defense,facility)<=0) continue;
      const separation=distance(creature,facility);
      if(separation<closest||(separation===closest&&facility.kind==='wall'&&target?.kind!=='wall')) {
        target=facility;
        closest=separation;
      }
    }
    if(!target) continue;
    if(closest<=1) {
      if(!hasDurability(target.kind)||tick%TICK_RATE!==0) continue;
      const previous=defenseHealth(defense,target);
      const health=Math.max(0,previous-4);
      defense.health[target.id]=health;
      events.push({kind:'damaged',tick,facilityId:target.id,amount:previous-health,health});
      if(health===0) events.push({kind:'destroyed',tick,facilityId:target.id,amount:previous,health});
      continue;
    }
    const next=approach(creature,target,(x,y)=>occupied.has(tile({x,y}))||blocked(x,y));
    if(!next) continue;
    occupied.delete(tile(creature));
    creature.x=next.x;
    creature.y=next.y;
    occupied.add(tile(creature));
  }
}

function repairFacilities(defense:DefenseState,tick:number,facilities:DefenseFacility[],events:DefenseEvent[]) {
  if(tick%TICK_RATE!==0) return;
  for(const station of facilities) {
    if(station.kind!=='robot_station'||!station.enabled||
      amountIn(station.input,defense.config.repairItem)<=0) continue;
    const target=facilities.find(facility=>hasDurability(facility.kind)&&team(facility)===team(station)&&distance(station,facility)<=8&&
      defenseHealth(defense,facility)>0&&defenseHealth(defense,facility)<WALL_DURABILITY);
    if(!target) continue;
    const previous=defenseHealth(defense,target);
    const health=Math.min(WALL_DURABILITY,previous+8);
    addStock(station.input,defense.config.repairItem,-1);
    if(health===WALL_DURABILITY) delete defense.health[target.id];
    else defense.health[target.id]=health;
    events.push({kind:'repaired',tick,facilityId:target.id,amount:health-previous,health});
  }
}

export function stepDefense(defense:DefenseState,tick:number,facilities:readonly DefenseFacility[],terrainBlocked:Blocked=()=>false):DefenseEvent[] {
  const sorted=[...facilities].sort(byId);
  const targets=sorted.filter(facility=>distance({x:0,y:0},facility)>defense.config.safeRadius&&defenseHealth(defense,facility)>0);
  const blocked=(x:number,y:number)=>isSafe({x,y},defense.config.safeRadius)||terrainBlocked(x,y)||
    sorted.some(facility=>distance({x,y},facility)===0&&defenseHealth(defense,facility)>0);
  const events:DefenseEvent[]=[];
  spawnWave(defense,tick,targets,blocked,events);
  operateTurrets(defense,tick,sorted,events);
  creaturesAct(defense,tick,targets,blocked,events);
  repairFacilities(defense,tick,sorted,events);
  return events;
}

export function isDefense(value:unknown):value is DefenseState {
  if(!value || typeof value!=='object') return false;
  const state=value as Partial<DefenseState>;
  if(!state.config || !state.health || !state.creatures || Array.isArray(state.health)||Array.isArray(state.creatures) ||
    !Number.isSafeInteger(state.wave) || state.wave!<0 || !Number.isSafeInteger(state.nextCreature) || state.nextCreature!<1) return false;
  try {createDefense(state.config);} catch {return false;}
  const creatures=Object.values(state.creatures);
  return new Set(creatures.map(creature=>creature&&tile(creature))).size===creatures.length && Object.values(state.health).every(hp=>Number.isInteger(hp)&&hp>=0&&hp<=30) &&
    Object.entries(state.creatures).every(([id,c])=>c && c.id===id && typeof c.teamId==='string' &&
      Number.isSafeInteger(c.x)&&Number.isSafeInteger(c.y)&&Number.isInteger(c.health)&&c.health>0&&c.health<=12);
}
