import { createWorld } from '@ie/world';
export { WORLD_GENERATOR_VERSION } from '@ie/world';
import { items, machines, recipes } from '@ie/content';
import { parseCommand, parseMovementInput, TICK_RATE, VERSION } from '@ie/protocol';
import type { Action, MovementIntent, Reply } from '@ie/protocol';
import { canOccupy, createPlayer, playerTile, stepPlayer, UNITS_PER_TILE } from './movement.ts';
import type { MovementWorld, OccupiedTile, PlayerPosition } from './movement.ts';
import { ResourceField } from './resources.ts';
import type { ResourceChange } from './resources.ts';
import { readExpedition } from './expedition-save.ts';
import type { ExpeditionSave } from './expedition-save.ts';
import { addStock, amountIn, BUFFER_LIMIT, containsTile, facilityId, facilitySize, INITIAL_SURVIVAL, makeFacility, stepFacility } from './facilities.ts';
import type { Facility, GroundDrop, Stock, Survival } from './facilities.ts';
import { acceptsMaterial,FacilityNetwork,inputStore,isLinkItem,linkKinds,makeLink,matchingLayer } from './networks.ts';
import type { Link } from './networks.ts';
import { createDefense,defenseHealth,hasDurability,stepDefense,WALL_DURABILITY } from './defense.ts';
import type { DefenseState } from './defense.ts';
import { applyEconomyCommand,canDamageEconomyAsset,createEconomy,setEconomyOnline } from './economy.ts';
import type { EconomyState } from './economy.ts';
export { getDiplomaticStatus } from './economy.ts';
export type { EconomyState } from './economy.ts';
import { bindTradeStock,refreshPublicOrders,stepFreight } from './freight.ts';
import { createRailway, stepRailway } from './railway.ts';
import type { Railway, RailShipment } from './railway.ts';
import { connectRailStocks, railCommand } from './infrastructure.ts';
import { createRobotQueue, decodeBlueprint, enqueueRobotJob, stepRobotJobs } from './blueprints.ts';
import type { RobotQueue } from './blueprints.ts';
export { railSignal } from './railway.ts';
export type { Railway, RailShipment } from './railway.ts';
export type { DefenseState } from './defense.ts';
export { hasDurability,WALL_DURABILITY } from './defense.ts';
export { captureBlueprint, encodeBlueprint, decodeBlueprint } from './blueprints.ts';
import { renewableResource, stepOperations } from './operations.ts';
export { accepts,acceptsMaterial,externalPort,inputStore,isLinkItem,linkKinds,matchingLayer } from './networks.ts';
export type { Link,LinkItem } from './networks.ts';
export { facilitySize, containsTile, BUFFER_LIMIT } from './facilities.ts';
export type { Facility, GroundDrop, Survival } from './facilities.ts';
export { applyResourceChange } from './resources.ts';
export type { ResourceChange } from './resources.ts';
export type { ExpeditionSave } from './expedition-save.ts';
export { playerTile, UNITS_PER_TILE } from './movement.ts';
export type { PlayerPosition } from './movement.ts';

export interface Stack { id: string; amount: number }
export interface Job { id: string; recipeId: string; amount: number; left: number; duration: number }
export interface Production { tick: number; item: string; made: number; used: number; source?:'hand'|'plant'; teamId?:string }
export interface Snapshot {
  tick: number;
  inventory: Record<string, number>;
  slots: (Stack | null)[];
  queue: Job[];
  enabled: Record<string, boolean>;
  production: Production[];
  player?: PlayerPosition;
  facilities?:Facility[];
  links?:Link[];
  survival?:Survival;
  drops?:GroundDrop[];
  railway?:Railway;
  defense?:DefenseState;
  robots?:RobotQueue;
  railEvents?:RailShipment[];
  economy?:EconomyState;
  invitations?:{teamId:string;role:string}[];
}
type Code = Extract<Reply, {type:'reject'}>['code'];
type Personal = Pick<Snapshot,'player'|'slots'|'queue'|'survival'>;
interface Participant {
  personal:Personal; movement:MovementIntent; sequence:number; replies:Map<string,Reply>; online:boolean; teamId:string; matureRole:boolean;
}
const idle=():MovementIntent=>({x:0,y:0,sprint:false});
const primitiveSlots=():Snapshot['slots']=>Array.from({length:24},(_,index)=>{
  const provisions=[{id:'wood',amount:48},{id:'stone',amount:32},{id:'food',amount:3}];
  return provisions[index]??null;
});
const actorOccupies=(actor:PlayerPosition,x:number,y:number)=>actor.x+256>x*UNITS_PER_TILE &&
  actor.x-256<(x+1)*UNITS_PER_TILE && actor.y+256>y*UNITS_PER_TILE && actor.y-256<(y+1)*UNITS_PER_TILE;

export const initialSnapshot: Snapshot = {
  tick: 0,
  inventory: {wood:48, stone:32, iron_ore:24, coal:18, plank:12, iron_ingot:8, copper_ore:14, charcoal:10},
  slots: Array.from({length:24}, () => null),
  queue: [],
  enabled: {mine:true, furnace:true, generator:true, warehouse:true, kiln:true},
  production: [],
};
initialSnapshot.slots = Array.from({length:24}, (_, index) => {
  const entry = Object.entries(initialSnapshot.inventory)[index];
  return entry ? {id:entry[0],amount:entry[1]} : null;
});

function changeStack(slots: Snapshot['slots'], id: string, delta: number) {
  for (const [index, stack] of slots.entries()) {
    if (stack?.id !== id || delta >= 0) continue;
    const used = Math.min(stack.amount, -delta);
    delta += used;
    slots[index] = stack.amount === used ? null : {...stack,amount:stack.amount-used};
  }
  const limit = items.get(id)?.stack ?? 100;
  for (const [index, stack] of slots.entries()) {
    if (stack?.id !== id || delta <= 0) continue;
    const added = Math.min(limit - stack.amount, delta);
    slots[index] = {...stack,amount:stack.amount+added};
    delta -= added;
  }
  for (const [index, stack] of slots.entries()) {
    if (stack || delta <= 0) continue;
    const added = Math.min(limit, delta);
    slots[index] = {id,amount:added};
    delta -= added;
  }
  return delta === 0;
}

export class Simulation {
  private state = structuredClone(initialSnapshot);
  private replies = new Map<string, Reply>();
  private movement: MovementIntent = {x:0,y:0,sprint:false};
  private movementSequence = -1;
  private collectedDrops = 0;

  get pickupRevision() { return this.collectedDrops; }

  private readonly world: MovementWorld | undefined;
  private readonly occupied: OccupiedTile;
  private resources: ResourceField | undefined;
  private movementWorld: MovementWorld | undefined;
  private network:FacilityNetwork|undefined;
  private participants=new Map<string,Participant>();
  private activeParticipant:Participant|undefined;
  private territoryAt:(x:number,y:number)=>string|undefined=()=>undefined;

  setTerritoryResolver(resolve:(x:number,y:number)=>string|undefined) {this.territoryAt=resolve;}

  private canAccessTile(team:string,x:number,y:number) {
    const owner=this.territoryAt(x,y);
    return owner===undefined||owner===team;
  }

  private readonly primitive:boolean;
  private readonly keepInventory:boolean;

  constructor(world?: MovementWorld, occupied: OccupiedTile = () => false, options:{primitive?:boolean;keepInventory?:boolean}={}) {
    this.world = world;
    this.occupied = (x,y)=>occupied(x,y)||!!this.state.facilities?.some(facility=>containsTile(facility,x,y));
    this.primitive = options.primitive??false;
    this.keepInventory = options.keepInventory??false;
    if(this.primitive && world) {
      this.state.facilities=[];
      this.state.links=[];
      this.state.survival={...INITIAL_SURVIVAL};
      this.state.railway=createRailway();
      this.state.defense=createDefense({seed:world.seed});
      this.state.robots=createRobotQueue();
      this.state.railEvents=[];
      this.state.economy=createEconomy([{id:'local',balance:0,online:1}],[]);
      this.state.slots=primitiveSlots();
    }
    if (world) {
      this.state.drops=[];
      this.state.player = createPlayer(world);
      this.setResources(world,new ResourceField(world));
    }
  }

  private setResources(world:MovementWorld,resources:ResourceField) {
    this.resources=resources;
    this.movementWorld={...world,tile:(x,y)=>resources.tile(x,y)};
  }

  get resourceRevision() {return this.resources?.revision??0;}

  resourceChanges():ResourceChange[] { return this.resources?.snapshot()??[]; }

  expeditionSave():ExpeditionSave {
    const {player,tick,slots,queue,production,enabled,facilities,links,survival,drops,railway,defense,robots,railEvents,economy}=this.snapshot();
    if(!this.world || !player) throw new Error('Expedition is unavailable');
    return {format:2,seed:this.world.seed,worldVersion:this.world.version,tick,player,slots,queue,production,enabled,facilities,links,survival,drops,railway,defense,robots,railEvents,economy,deposits:this.resourceChanges()};
  }

  restoreExpedition(value:unknown) {
    if(!this.world) throw new Error('Expedition is unavailable');
    const {player,tick,slots,queue,production,enabled,deposits,facilities,links,survival,drops,railway,defense,robots,railEvents,economy}=structuredClone(readExpedition(value,this.world,Object.keys(initialSnapshot.enabled)));
    const resources=new ResourceField(this.world);
    resources.restore(deposits);
    const restoredWorld={...this.world,tile:(x:number,y:number)=>resources.tile(x,y)};
    if(!canOccupy(restoredWorld,(x,y)=>!!facilities?.some(facility=>containsTile(facility,x,y)),player.x,player.y)) throw new Error('Saved position is obstructed');
    if(defense) {
      const walls=new Set<string>();
      for(const facility of facilities??[]) {
        if(hasDurability(facility.kind)) walls.add(facility.id);
        else if(defense.health[facility.id]===0) facility.enabled=true;
      }
      for(const id of Object.keys(defense.health)) if(!walls.has(id)) delete defense.health[id];
    }
    this.state={player,tick,slots,queue,production,enabled,inventory:{},drops:drops??[],
      ...(this.primitive || facilities?{facilities:facilities??[],links:links??[],survival:survival??{...INITIAL_SURVIVAL},railway:railway??createRailway(),defense:defense??createDefense({seed:this.world.seed}),
        robots:robots??createRobotQueue(),railEvents:railEvents??[],economy:economy??createEconomy([{id:'local',balance:0,online:1}],[])}: {})};
    this.setResources(this.world,resources);
    this.network=undefined;
    this.movement={x:0,y:0,sprint:false};
    this.movementSequence=-1;
    this.replies.clear();
  }

  private personal():Personal {
    const {player,slots,queue,survival}=this.state;
    return {player,slots,queue,survival};
  }

  private withParticipant<T>(participant:Participant,task:()=>T):T {
    const personal=this.personal(),movement=this.movement,sequence=this.movementSequence,replies=this.replies;
    Object.assign(this.state,participant.personal);
    this.movement=participant.movement;
    this.movementSequence=participant.sequence;
    this.replies=participant.replies;
    this.activeParticipant=participant;
    try {return task();}
    finally {
      participant.personal=this.personal();
      participant.movement=this.movement;
      participant.sequence=this.movementSequence;
      Object.assign(this.state,personal);
      this.movement=movement;
      this.movementSequence=sequence;
      this.replies=replies;
      this.activeParticipant=undefined;
    }
  }

  join(playerId:string,teamId=playerId,matureRole=true) {
    if(!this.world) throw new Error('A world is required for multiplayer');
    const known=this.participants.get(playerId);
    const economy=this.state.economy;
    if(economy&&!Object.hasOwn(economy.teams,teamId)) Object.defineProperty(economy.teams,teamId,
      {value:{id:teamId,balance:0,online:0},enumerable:true,writable:true,configurable:true});
    if(known) {
      const previousTeam=known.teamId;
      known.teamId=teamId;known.matureRole=matureRole;known.online=true;known.sequence=-1;
      this.updateTeamOnline(previousTeam);this.updateTeamOnline(teamId);
      return;
    }
    this.participants.set(playerId,{
      personal:{player:createPlayer(this.world),slots:primitiveSlots(),queue:[],survival:{...INITIAL_SURVIVAL}},
      movement:idle(),sequence:-1,replies:new Map(),online:true,teamId,matureRole,
    });
    this.updateTeamOnline(teamId);
  }

  private updateTeamOnline(teamId:string) {
    if(this.state.economy) setEconomyOnline(this.state.economy,teamId,[...this.participants.values()].filter(p=>p.online&&p.teamId===teamId).length);
  }

  disconnect(playerId:string) {
    const player=this.participants.get(playerId);
    if(player) {player.online=false;player.movement=idle();this.updateTeamOnline(player.teamId);}
  }

  dispatchPlayer(playerId:string,input:unknown):Reply {
    const player=this.participants.get(playerId);
    if(!player?.online) return {v:VERSION,type:'reject',tick:this.state.tick,requestId:parseCommand(input)?.requestId??'',code:'NO_PERMISSION'};
    return this.withParticipant(player,()=>this.dispatch('operator',input));
  }

  snapshotPlayer(playerId:string):Snapshot {
    const player=this.participants.get(playerId);
    if(!player) throw new Error('Unknown player');
    return this.withParticipant(player,()=>this.snapshot());
  }

  roomCheckpoint() {
    return {version:1,world:this.expeditionSave(),participants:[...this.participants].map(([id,p])=>({
      id,teamId:p.teamId,matureRole:p.matureRole,personal:structuredClone(p.personal),
    }))};
  }

  restoreRoom(value:unknown) {
    if(!this.world||!value||typeof value!=='object') throw new Error('Invalid room checkpoint');
    const candidate=structuredClone(value) as {version:unknown;world:ExpeditionSave;participants:unknown[]};
    if(candidate.version!==1 || !Array.isArray(candidate.participants)) throw new Error('Invalid room checkpoint');
    const checkpoint=readExpedition(candidate.world,this.world,Object.keys(initialSnapshot.enabled));
    const participants=new Map<string,Participant>();
    for(const entry of candidate.participants) {
      if(!entry||typeof entry!=='object') throw new Error('Invalid saved participant');
      const {id,teamId,matureRole,personal}=entry as {id:unknown;teamId:unknown;matureRole:unknown;personal?:Personal};
      if(typeof id!=='string'||typeof teamId!=='string'||typeof matureRole!=='boolean'||!personal||
        participants.has(id)||!checkpoint.economy||!Object.hasOwn(checkpoint.economy.teams,teamId)) throw new Error('Invalid saved participant');
      const player=readExpedition({...checkpoint,...personal},this.world,Object.keys(initialSnapshot.enabled));
      const site={...this.world,tile:(x:number,y:number)=>this.world!.tile(x,y)};
      const resources=new ResourceField(this.world);
      resources.restore(checkpoint.deposits);
      site.tile=(x,y)=>resources.tile(x,y);
      if(!canOccupy(site,(x,y)=>!!checkpoint.facilities?.some(f=>containsTile(f,x,y)),player.player.x,player.player.y)) {
        throw new Error('Saved participant position is obstructed');
      }
      participants.set(id,{personal:{player:player.player,slots:player.slots,queue:player.queue,survival:player.survival},
        movement:idle(),sequence:-1,replies:new Map(),online:false,teamId,matureRole});
    }
    this.restoreExpedition(checkpoint);
    this.participants=participants;
    for(const team of Object.keys(this.state.economy?.teams??{})) this.updateTeamOnline(team);
  }

  snapshotWorld() {
    const {facilities,drops,links,railway,defense,economy}=this.state;
    const players=Object.fromEntries([...this.participants].flatMap(([id,p])=>p.online&&p.personal.player?[[id,p.personal.player]]:[]));
    return structuredClone({tick:this.state.tick,facilities,drops,links,railway,defense,economy,players,deposits:this.resourceChanges()});
  }

  get snapshotTick() { return this.state.tick; }

  snapshot(): Snapshot {
    const snapshot = structuredClone(this.state);
    snapshot.inventory = {};
    for (const stack of snapshot.slots) {
      if (stack) snapshot.inventory[stack.id] = (snapshot.inventory[stack.id] ?? 0) + stack.amount;
    }
    return snapshot;
  }

  dispatch(actor: string, input: unknown): Reply {
    const reject = (requestId: string, code: Code): Reply => ({
      v: VERSION, type: 'reject', tick: this.state.tick, requestId, code,
    });
    const movement = parseMovementInput(input);
    if (movement) {
      if (actor !== 'operator') return reject('', 'NO_PERMISSION');
      if (!this.state.player) return reject('', 'INVALID');
      if (movement.seq <= this.movementSequence) return reject('', 'CONFLICT');
      this.movementSequence = movement.seq;
      this.movement = movement.payload;
      return {v:VERSION,type:'ack',requestId:'',tick:this.state.tick};
    }
    const command = parseCommand(input);
    if (!command) return reject('', 'INVALID');
    if (actor !== 'operator') return reject(command.requestId, 'NO_PERMISSION');
    const old = this.replies.get(command.requestId);
    if (old) return old;
    if (this.replies.size >= 10000) return reject(command.requestId, 'RATE_LIMIT');
    const code = this.apply(command.requestId, command.payload);
    const reply: Reply = code ? reject(command.requestId, code) :
      {v: VERSION, type: 'ack', requestId: command.requestId, tick: this.state.tick};
    this.replies.set(command.requestId, reply);
    return reply;
  }

  private apply(requestId: string, action: Action): Code | undefined {
    if(action.action==='eat') {
      const survival=this.state.survival;
      if(!survival || survival.hunger===100) return 'CONFLICT';
      const slots=structuredClone(this.state.slots);
      const food=changeStack(slots,'food',-1);
      if(!food && !changeStack(slots,'berries',-1)) return 'INSUFFICIENT';
      survival.hunger=Math.min(100,survival.hunger+35);
      this.state.slots=slots;
      return;
    }
    if(action.action==='drop') {
      const {player,slots}=this.state;
      const stack=slots[action.slot];
      if(!player||!stack||stack.id!==action.itemId||stack.amount<action.amount) return 'INVALID';
      const {x,y}=playerTile(player);
      this.drop(x,y,{[stack.id]:action.amount},this.state.tick+2*TICK_RATE);
      slots[action.slot]=stack.amount===action.amount?null:{...stack,amount:stack.amount-action.amount};
      return;
    }
    if(action.action==='recover') {
      const teamId=this.activeParticipant?.teamId;
      const drop=this.state.drops?.find(value=>value.id===action.entityId&&value.teamId===teamId);
      if(!drop) return 'INVALID';
      if(!this.near(drop.x,drop.y,2)) return 'OUT_OF_RANGE';
      if((drop.pickupAt??0)>this.state.tick) return 'CONFLICT';
      return this.pickup(drop)?undefined:'CONFLICT';
    }
    if(action.action==='tradeRegister'||action.action==='tradeCreate'||action.action==='tradeMatch'||
       action.action==='tradeCancel'||action.action==='diplomacy'||action.action==='attack') {
      const economy=this.state.economy;
      if(!economy) return 'INVALID';
      const teamId=this.activeParticipant?.teamId??'local';
      const elevated=this.activeParticipant?.matureRole??true;
      const facility='entityId' in action?this.state.facilities?.find(f=>f.id===action.entityId):undefined;
      if(action.action==='attack') {
        const defense=this.state.defense;
        if(!facility?.teamId || !defense || !this.near(facility.x,facility.y,3)) return 'OUT_OF_RANGE';
        if(!canDamageEconomyAsset(economy,{kind:'player',teamId},facility.teamId)) return 'NO_PERMISSION';
        if(!hasDurability(facility.kind)) return 'INVALID';
        const slots=structuredClone(this.state.slots);
        if(!changeStack(slots,'turret_ammo',-1)) return 'INSUFFICIENT';
        this.state.slots=slots;
        defense.health[facility.id]=Math.max(0,defenseHealth(defense,facility)-4);
        if(defense.health[facility.id]===0) facility.enabled=false;
        return;
      }
      if(!elevated) return 'NO_PERMISSION';
      if(action.action==='tradeRegister') {
        if(!facility||!this.state.railway?.stations[facility.id]||!this.near(facility.x,facility.y,5)) return 'OUT_OF_RANGE';
        if(economy.stations[facility.id] || (facility.teamId??'local')!==teamId) return 'CONFLICT';
        economy.stations[facility.id]={id:facility.id,teamId:action.publicDepot?null:teamId,stock:facility.output};
        refreshPublicOrders(economy);
        return;
      }
      const actor={teamId,finance:elevated,diplomacy:elevated};
      const intent=action.action==='tradeCreate'?{kind:'orderCreate' as const,side:action.side,stationId:action.entityId,
        item:action.itemId,amount:action.amount,unitPrice:action.price,expiresAt:this.state.tick+TICK_RATE*60*30}:
        action.action==='tradeMatch'?{kind:'orderMatch' as const,buyOrderId:action.buyId,sellOrderId:action.sellId,amount:action.amount}:
        action.action==='tradeCancel'?{kind:'orderCancel' as const,orderId:action.orderId}:{kind:action.kind,targetTeamId:action.teamId};
      const result=applyEconomyCommand(economy,actor,requestId,intent);
      return result.ok?undefined:result.code==='STALE'?'CONFLICT':result.code;
    }
    if(action.action==='railBuild'||action.action==='railRemove'||action.action==='railDock'||action.action==='trainBuild'||action.action==='trainRoute') {
      const {railway,facilities}=this.state;
      if(!railway||!facilities||!this.resources) return 'INVALID';
      const station='entityId' in action?facilities.find(value=>value.id===action.entityId):undefined;
      const x='x' in action?action.x:station?.x,y='y' in action?action.y:station?.y;
      if(x===undefined||y===undefined) return 'INVALID';
      if(!this.near(x,y,5)) return 'OUT_OF_RANGE';
      const slots=structuredClone(this.state.slots);
      if(action.action==='railBuild') {
        const tile=this.resources.tile(x,y);
        if(this.occupied(x,y)||tile.terrain==='river'||tile.terrain==='lake'||tile.resource?.kind==='wood') return 'CONFLICT';
        if(!changeStack(slots,'rail_track',-1)) return 'INSUFFICIENT';
      }
      if(action.action==='trainBuild' && !changeStack(slots,'rail_train',-1)) return 'INSUFFICIENT';
      if(!railCommand(railway,action,facilities)) return 'CONFLICT';
      if(action.action==='railBuild') railway.tiles[facilityId(x,y)].teamId=this.activeParticipant?.teamId??'local';
      if(action.action==='railRemove') this.drop(x,y,{rail_track:1});
      this.state.slots=slots;
      return;
    }
    if(action.action==='blueprintPlace'||action.action==='robotRemove'||action.action==='robotRepair') {
      const {robots,facilities}=this.state;
      if(!robots||!facilities) return 'INVALID';
      const depotId='depotId' in action?action.depotId:action.entityId;
      const depot=facilities.find(value=>value.id===depotId&&value.kind==='warehouse');
      if(!depot||!this.near(depot.x,depot.y,5)) return 'OUT_OF_RANGE';
      const teamId=this.activeParticipant?.teamId??'local';
      if((depot.teamId??'local')!==teamId) return 'NO_PERMISSION';
      if(!this.robotStation(teamId,depot.x,depot.y)) return 'INSUFFICIENT';
      if(action.action==='blueprintPlace') {
        const blueprint=decodeBlueprint(action.blueprint);
        if(!blueprint) return 'INVALID';
        if(!this.near(action.x,action.y,12)) return 'OUT_OF_RANGE';
        enqueueRobotJob(robots,{teamId,depotId,action:{kind:'build',blueprint,x:action.x,y:action.y}});
      } else {
        if(action.action==='robotRepair'&&!facilities.some(f=>f.id===action.entityId&&hasDurability(f.kind))) return 'INVALID';
        enqueueRobotJob(robots,{teamId,depotId,action:{kind:action.action==='robotRemove'?'remove':'repair',facilityId:action.entityId}});
      }
      return;
    }
    if(action.action==='linkBuild'||action.action==='linkRemove'||action.action==='linkFilter') {
      const {itemId,x,y}=action;
      if(!this.state.links || !isLinkItem(itemId)) return 'INVALID';
      if(!this.near(x,y,5)) return 'OUT_OF_RANGE';
      const layer=linkKinds[itemId];
      const existing=this.state.links.find(link=>link.x===x&&link.y===y&&
        (linkKinds[link.item]===layer || ['item','smart'].includes(layer)&&['item','smart'].includes(linkKinds[link.item])));
      const slots=structuredClone(this.state.slots);
      if(action.action==='linkBuild') {
        if(existing) return 'CONFLICT';
        if(!changeStack(slots,itemId,-1)) return 'INSUFFICIENT';
        this.state.links.push({...makeLink(itemId,x,y,action.rotation),teamId:this.activeParticipant?.teamId??'local'});
      } else {
        if(!existing || existing.item!==itemId) return 'INVALID';
        if(action.action==='linkFilter') {
          if(action.filter&&!matchingLayer(layer,action.filter)) return 'INVALID';
          existing.filter=action.filter||undefined;
          return;
        }
        const bundle={...existing.stock};
        addStock(bundle,itemId,1);
        this.drop(x,y,bundle);
        this.state.links=this.state.links.filter(link=>link!==existing);
      }
      this.state.slots=slots;this.network=undefined;
      return;
    }
    if(action.action==='place' || action.action==='remove' || action.action==='rotate' || action.action==='setRecipe' ||
       action.action==='supply' || action.action==='unload' || action.action==='withdraw') return this.workFacility(action);
    if (action.action === 'gather') {
      const player=this.state.player;
      if(!player || !this.resources) return 'INVALID';
      const {x,y}=action;
      const dx=(x+.5)*UNITS_PER_TILE-player.x,dy=(y+.5)*UNITS_PER_TILE-player.y;
      if(dx*dx+dy*dy>(UNITS_PER_TILE*2)**2) return 'OUT_OF_RANGE';
      if(this.occupied(x,y)) return 'CONFLICT';
      const resource=this.resources.tile(x,y).resource;
      if(!resource) return 'INSUFFICIENT';
      const sacks=this.state.slots;
      const tool=resource.kind==='wood'?'stone_axe':'stone_pickaxe';
      const hasTool=sacks.some(slot=>slot?.id===tool);
      if(resource.kind==='crude_oil' || this.primitive && !renewableResource(resource.kind) && resource.kind!=='stone' && !hasTool) return 'NO_PERMISSION';
      const amount=Math.min(hasTool?8:4,resource.amount);
      this.drop(x,y,{[resource.kind]:amount});
      this.resources.record(x,y,resource.amount-amount,this.state.tick,renewableResource(resource.kind));
      return;
    }
    if (action.action === 'setEnabled') {
      const facility=this.state.facilities?.find(value=>value.id===action.entityId);
      if(facility) {
        if(!this.near(facility.x,facility.y,4)) return 'OUT_OF_RANGE';
        if(action.enabled&&hasDurability(facility.kind)&&this.state.defense&&defenseHealth(this.state.defense,facility)<=0) return 'DEVICE_DESTROYED';
        facility.enabled=action.enabled;
        return;
      }
      if (!Object.hasOwn(this.state.enabled, action.entityId)) return 'INVALID';
      this.state.enabled[action.entityId] = action.enabled;
      return;
    }
    if (action.action === 'transfer') {
      const {fromSlot, toSlot, amount} = action;
      const from = this.state.slots[fromSlot];
      const to = this.state.slots[toSlot];
      if (!from || fromSlot === toSlot || from.amount < amount) return 'INVALID';
      if (to && to.id !== from.id) {
        if (amount !== from.amount) return 'CONFLICT';
        this.state.slots[fromSlot] = to;
        this.state.slots[toSlot] = from;
        return;
      }
      if ((to?.amount ?? 0) + amount > (items.get(from.id)?.stack ?? 100)) return 'CONFLICT';
      this.state.slots[fromSlot] = amount === from.amount ? null : {...from,amount:from.amount-amount};
      this.state.slots[toSlot] = {id:from.id,amount:(to?.amount ?? 0)+amount};
      return;
    }
    if(action.action!=='craft') return 'INVALID';
    const recipe = recipes.get(action.recipeId);
    if (!recipe || recipe.machine !== 'workbench') return 'INVALID';
    if (this.state.queue.length >= 8) return 'CONFLICT';
    const slots = structuredClone(this.state.slots);
    for (const [item, count] of Object.entries(recipe.inputs)) {
      const used = count * action.amount;
      if (!changeStack(slots, item, -used)) return 'INSUFFICIENT';
    }
    this.state.slots = slots;
    for (const [item, count] of Object.entries(recipe.inputs)) {
      this.state.production.push({tick:this.state.tick,item,used:count*action.amount,made:0,source:'hand',teamId:this.activeParticipant?.teamId});
    }
    const duration = Math.ceil(recipe.seconds * TICK_RATE) * action.amount;
    this.state.queue.push({id:requestId,recipeId:recipe.id,amount:action.amount,left:duration,duration});
  }

  private near(x:number,y:number,radius:number) {
    const player=this.state.player;
    return player && ((x+.5)*UNITS_PER_TILE-player.x)**2+((y+.5)*UNITS_PER_TILE-player.y)**2<=(radius*UNITS_PER_TILE)**2;
  }

  private placementBlocker(facility:Facility,except?:Facility):Code|undefined {
    const {width,height}=facilitySize(facility.kind,facility.rotation);
    const player=this.state.player!;
    for(let y=facility.y;y<facility.y+height;y++) for(let x=facility.x;x<facility.x+width;x++) {
      if(x>0x7fffffff || y>0x7fffffff) return 'TERRAIN_BLOCKED';
      const tile=this.resources!.tile(x,y);
      const intersects=actorOccupies(player,x,y) || [...this.participants.values()].some(p=>
        p!==this.activeParticipant&&p.online&&p.personal.player&&actorOccupies(p.personal.player,x,y));
      if(intersects) return 'PLAYER_IN_FOOTPRINT';
      if(this.state.railway?.tiles[facilityId(x,y)] || (x===this.world?.spawn.x&&y===this.world.spawn.y) ||
          this.state.facilities!.some(other=>other!==except&&containsTile(other,x,y))) return 'FOOTPRINT_OCCUPIED';
      if(tile.terrain==='river'||tile.terrain==='lake'||tile.resource?.kind==='wood') return 'TERRAIN_BLOCKED';
    }
  }

  private workFacility(action:Extract<Action,{action:'place'|'remove'|'recover'|'rotate'|'setRecipe'|'supply'|'unload'|'withdraw'}>):Code|undefined {
    const facilities=this.state.facilities;
    if(!facilities || !this.resources) return 'INVALID';
    if(action.action==='place') {
      const {kind,x,y,rotation}=action;
      if(!machines.has(kind)) return 'INVALID';
      if(!this.near(x,y,4)) return 'OUT_OF_RANGE';
      const facility=makeFacility(kind,x,y,rotation);
      facility.teamId=this.activeParticipant?.teamId??'local';
      const blocker=this.placementBlocker(facility);
      if(blocker) return blocker;
      const slots=structuredClone(this.state.slots);
      if(!changeStack(slots,kind,-1)) return 'INSUFFICIENT';
      this.state.slots=slots;
      if(this.state.defense) delete this.state.defense.health[facility.id];
      facilities.push(facility);
      this.network=undefined;
      return;
    }
    const facility=facilities.find(value=>value.id===action.entityId);
    if(!facility) return 'INVALID';
    if(!this.near(facility.x,facility.y,4)) return 'OUT_OF_RANGE';
    if(action.action==='rotate') {
      if(facility.job) return 'RECIPE_RUNNING';
      const blocker=this.placementBlocker({...facility,rotation:action.rotation},facility);
      if(blocker) return blocker;
      facility.rotation=action.rotation;
      this.network=undefined;
      return;
    }
    if(action.action==='setRecipe') {
      if(!machines.get(facility.kind)?.recipes.includes(action.recipeId)) return 'INVALID';
      if(facility.job) return 'RECIPE_RUNNING';
      facility.recipeId=action.recipeId;
      return;
    }
    const slots=structuredClone(this.state.slots);
    if(action.action==='remove') {
      if(this.state.railway?.stations[facility.id]) return 'STATION_CONNECTED';
      const bundle:Stock={[facility.kind]:1};
      const inputs=facility.job?{...recipes.get(facility.job.recipeId)!.inputs}:{};
      if(facility.job?.heat) addStock(inputs,facility.job.heat,1);
      for(const store of [facility.input,facility.output,inputs]) for(const [id,count] of Object.entries(store)) addStock(bundle,id,count);
      this.drop(facility.x,facility.y,bundle);
      this.state.facilities=facilities.filter(value=>value!==facility);
      if(this.state.defense) delete this.state.defense.health[facility.id];
      this.network=undefined;
      return;
    }
    if(action.action!=='supply' && action.action!=='unload' && action.action!=='withdraw') return 'INVALID';
    const {itemId,amount}=action;
    const store=action.action==='unload'?(facility.kind==='rail_station'?facility.input:facility.output):inputStore(facility);
    if(this.state.economy?.stations[facility.id]?.teamId===null && action.action!=='supply') return 'NO_PERMISSION';
    if(action.action==='supply') {
      if(!acceptsMaterial(facility,itemId)) return 'INVALID';
      if(amountIn(store,itemId)+amount>BUFFER_LIMIT) return 'INPUT_FULL';
      if(!changeStack(slots,itemId,-amount)) return 'INSUFFICIENT';
      addStock(store,itemId,amount);
    } else {
      if(amountIn(store,itemId)<amount) return 'INSUFFICIENT';
      if(!changeStack(slots,itemId,amount)) return 'BACKPACK_FULL';
      addStock(store,itemId,-amount);
    }
    this.state.slots=slots;
    return;
  }

  private pickup(drop:GroundDrop) {
    const slots=this.state.slots;
    let collected=false;
    for(const [id,count] of Object.entries(drop.stock)) {
      const limit=items.get(id)!.stack;
      const capacity=slots.reduce((sum,stack)=>sum+(!stack?limit:stack.id===id?limit-stack.amount:0),0);
      const amount=Math.min(capacity,count);
      if(!amount) continue;
      changeStack(slots,id,amount);
      addStock(drop.stock,id,-amount);
      collected=true;
    }
    if(collected) this.collectedDrops++;
    if(!Object.keys(drop.stock).length) this.state.drops=this.state.drops!.filter(value=>value!==drop);
    return collected;
  }

  private drop(x:number,y:number,stock:Stock,pickupAt?:number) {
    const drops=this.state.drops!;
    const id=facilityId(x,y);
    const teamId=this.activeParticipant?.teamId;
    const existing=drops.find(value=>value.id===id&&value.teamId===teamId);
    if(existing) {
      for(const [item,count] of Object.entries(stock)) addStock(existing.stock,item,count);
      if(pickupAt!==undefined) existing.pickupAt=Math.max(existing.pickupAt??0,pickupAt);
    } else drops.push({id,x,y,stock,teamId,...(pickupAt===undefined?{}:{pickupAt})});
  }

  private survive() {
    const {player,survival,tick}=this.state;
    if(!player || !survival || !this.world || tick%TICK_RATE!==0) return;
    if(survival.hunger>0) {
      if(tick%(TICK_RATE*6)===0) survival.hunger--;
      if(player.sprinting && tick%(TICK_RATE*2)===0) survival.hunger=Math.max(0,survival.hunger-1);
      return;
    }
    if(--survival.health>0) return;
    if(!this.keepInventory) {
      const snapshot=this.snapshot();
      const tile=playerTile(player);
      if(Object.keys(snapshot.inventory).length) this.drop(tile.x,tile.y,snapshot.inventory);
      this.state.slots=this.state.slots.map(()=>null);
    }
    this.state.player=createPlayer(this.world);
    this.state.survival={...INITIAL_SURVIVAL};
    this.movement={x:0,y:0,sprint:false};
  }

  step() {
    this.state.tick++;
    const players=[...this.participants].sort((a,b)=>a[0].localeCompare(b[0]));
    if(players.length) {
      for(const [,participant] of players) if(participant.online) this.withParticipant(participant,()=>this.stepPersonal());
    } else this.stepPersonal();
    this.resources?.grow(this.state.tick,(x,y)=>this.occupied(x,y) || (players.length
      ? players.some(([,p])=>p.online&&p.personal.player&&actorOccupies(p.personal.player,x,y))
      : !!this.state.player&&actorOccupies(this.state.player,x,y)));
    if(this.resources && this.state.facilities && this.state.links) {
      this.network??=new FacilityNetwork(this.state.facilities,this.state.links);
      this.network.stepEnergy();
      this.network.stepMaterials();
      for(const facility of this.state.facilities) {
        stepOperations(facility,this.resources,this.state.tick,this.state.facilities,(team,x,y)=>this.canAccessTile(team,x,y));
        stepFacility(facility,this.state.tick,this.state.production);
      }
    }
    this.stepInfrastructure(players);
    while (this.state.production[0]?.tick < this.state.tick - 600 * TICK_RATE) this.state.production.shift();
  }

  private stepInfrastructure(players:[string,Participant][]) {
    const {facilities,links,railway,defense,robots,tick,economy}=this.state;
    if(!facilities||!links||!railway||!defense||!robots||!this.resources) return;
    if(economy && tick%4===0) {
      bindTradeStock(economy,facilities);
      stepFreight(economy,railway,tick);
    }
    if(tick%4===0 && Object.keys(railway.trains).length) {
      connectRailStocks(railway,facilities);
      const delivered=stepRailway(railway,tick);
      if(delivered.length) this.state.railEvents=[...(this.state.railEvents??[]),...delivered].slice(-80);
    }
    const blocked=(x:number,y:number)=>{
      if(x< -0x80000000||y< -0x80000000||x>0x7fffffff||y>0x7fffffff) return true;
      const tile=this.resources!.tile(x,y);
      return tile.terrain==='river'||tile.terrain==='lake'||tile.resource?.kind==='wood';
    };
    if(tick%4===0||tick%TICK_RATE===0||tick%defense.config.intervalTicks===0) {
      const targets=facilities.map(f=>({...f,...facilitySize(f.kind,f.rotation),
        enabled:f.enabled&&((machines.get(f.kind)?.powerKW??0)===0||(f.powerPPM??0)>0)}));
      const events=stepDefense(defense,tick,targets,blocked);
      for(const event of events) if(event.kind==='destroyed'||event.kind==='repaired') {
        const target=facilities.find(f=>f.id===event.facilityId);
        if(target) target.enabled=event.kind==='repaired';
      }
    }
    if(tick%20 || !Object.values(robots.jobs).some(job=>job.status!=='complete'&&job.status!=='cancelled')) return;
    const damage=Object.fromEntries(facilities.flatMap(f=>{
      const delta=WALL_DURABILITY-defenseHealth(defense,f);
      return delta>0?[[f.id,delta]]:[];
    }));
    const beforeFacilities=new Set(facilities),beforeLinks=links.length;
    stepRobotJobs(robots,{facilities,links,railway,damage},{
      authorize:(team,operation,x,y)=>{
        if(!this.canAccessTile(team,x,y)) return false;
        if(operation==='build') return true;
        if(operation==='depot'&&!this.robotStation(team,x,y)) return false;
        if(operation==='remove'&&railway.stations[facilityId(x,y)]) return false;
        const target=facilities.find(facility=>containsTile(facility,x,y));
        return !!target&&(target.teamId??'local')===team;
      },
      buildable:(x,y,kind)=>{
        if(kind==='link') return true;
        return !blocked(x,y) && !(x===this.world?.spawn.x&&y===this.world.spawn.y) &&
          !(players.length
            ? players.some(([,player])=>player.online&&player.personal.player&&actorOccupies(player.personal.player,x,y))
            : this.state.player&&actorOccupies(this.state.player,x,y));
      },
    });
    for(const [id,hp] of Object.entries(defense.health)) {
      const target=facilities.find(value=>value.id===id);
      if(!target||!hasDurability(target.kind)) {delete defense.health[id];continue;}
      if(!damage[id]&&hp<WALL_DURABILITY) {
        delete defense.health[id];
        target.enabled=true;
      }
    }
    if(beforeFacilities.size!==facilities.length || facilities.some(facility=>!beforeFacilities.has(facility)) ||
      beforeLinks!==links.length) this.network=undefined;
  }

  private robotStation(team:string,x:number,y:number) {
    return this.state.facilities?.find(station=>station.kind==='robot_station'&&(station.teamId??'local')===team&&
      station.enabled&&(station.powerPPM??0)>0&&(station.input.robot??0)>0&&Math.abs(station.x-x)+Math.abs(station.y-y)<=12);
  }

  private stepPersonal() {
    if (this.movementWorld && this.state.player) {
      this.state.player=stepPlayer(this.state.player,this.movement,this.movementWorld,this.occupied);
    }
    const teamId=this.activeParticipant?.teamId;
    for(const pile of this.state.drops??[]) {
      if(pile.teamId===teamId&&(pile.pickupAt??0)<=this.state.tick&&this.near(pile.x,pile.y,1.25)) this.pickup(pile);
    }
    this.survive();
    const job = this.state.queue[0];
    if (!job) return;
    job.left = Math.max(0, job.left - 1);
    if (job.left > 0) return;
    const recipe = recipes.get(job.recipeId)!;
    const slots = structuredClone(this.state.slots);
    for (const [item, count] of Object.entries(recipe.outputs)) {
      if (!changeStack(slots, item, count * job.amount)) return;
    }
    this.state.slots = slots;
    for (const [item, count] of Object.entries(recipe.outputs)) {
      this.state.production.push({tick:this.state.tick,item,made:count*job.amount,used:0,source:'hand',teamId:this.activeParticipant?.teamId});
    }
    this.state.queue.shift();
  }
}

export function createMultiplayerSimulation(seed:number,options:{keepInventory?:boolean;waveInterval?:number;waves?:boolean}={}) {
  const simulation=new Simulation(createWorld(seed),undefined,{primitive:true,keepInventory:options.keepInventory});
  if(options.waveInterval!==undefined||options.waves===false) {
    const save=simulation.expeditionSave();
    save.defense=createDefense({seed,enabled:options.waves??true,intervalTicks:options.waveInterval??20*60*TICK_RATE});
    simulation.restoreExpedition(save);
  }
  return simulation;
}
