import { parseCommand, parseMovementInput, VERSION } from '@ie/protocol';
import type { Action, Command, MovementInput, Reply } from '@ie/protocol';
import { facilitySize, UNITS_PER_TILE } from '@ie/simulation';
import type { Facility, GroundDrop, PlayerPosition, ResourceChange, Snapshot } from '@ie/simulation';
import { identifier, record, sequence } from './accounts.ts';
import type { Account } from './accounts.ts';

export interface SharedWorld {
  facilities?: Facility[];
  drops?: GroundDrop[];
  links?:Snapshot['links'];
  railway?:Snapshot['railway'];
  economy?:Snapshot['economy'];
  players: Record<string,PlayerPosition>;
  deposits: ResourceChange[];
}

export interface MultiplayerCore {
  readonly snapshotTick: number;
  join(playerId:string,teamId?:string,owner?:boolean):void;
  disconnect(playerId: string): void;
  dispatchPlayer(playerId: string, input: unknown): Reply;
  snapshotPlayer(playerId: string): Snapshot;
  snapshotWorld(): SharedWorld;
  step(): void;
  roomCheckpoint?():unknown;
  restoreRoom?(value:unknown):void;
  setTerritoryResolver?(resolve:(x:number,y:number)=>string|undefined):void;
}

type Code = Extract<Reply,{type:'reject'}>['code'] | 'STALE';
type Response = Exclude<Reply,{type:'reject'}> | {v:1;type:'reject';requestId:string;tick:number;code:Code};
interface Claim { action:'claim'; x:number; y:number }
interface ClaimCommand extends Omit<Command,'payload'> { payload:Claim }
type GameCommand = ClaimCommand | Command;
type Mutation = GameCommand | MovementInput;
interface Receipt { fingerprint:string; response?:Response }
interface Session { account:Account; lastSeq:number; receipts:Map<string,Receipt>; pending:Mutation[] }
interface Territory { teamId:string; x:number; y:number; radius:number }

const CLAIM_RADIUS = 16;
const MAX_REQUEST_IDS = 10000;
const inRange = (x:number,y:number,a:number,b:number,radius:number) =>
  (x-a)**2+(y-b)**2 <= radius**2;
const tileCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;
const compareIds = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;

export function parseControl(value: unknown) {
  if (!record(value) || Object.keys(value).length !== 5 || value.v !== VERSION ||
      !identifier(value.requestId) || !sequence(value.seq) || !record(value.payload)) return;
  return {type:value.type,requestId:value.requestId,payload:value.payload};
}

function parseClaim(value: unknown): ClaimCommand | undefined {
  const control = parseControl(value);
  if (!control || !record(value) || control.type !== 'command' || !sequence(value.seq)) return;
  const {payload,requestId} = control;
  if (Object.keys(payload).length !== 3 || payload.action !== 'claim' ||
      !tileCoordinate(payload.x) || !tileCoordinate(payload.y)) return;
  return {v:VERSION,type:'command',seq:value.seq,requestId,payload:{action:'claim',x:payload.x,y:payload.y}};
}

export class Authority {
  private readonly sessions = new Map<string,Session>();
  private readonly online = new Set<string>();
  private readonly territories: Territory[] = [];
  private readonly owners = new Map<string,string>();
  private readonly invitations=new Map<string,{teamId:string;role:'builder'|'member'}[]>();
  private readonly membership=new Map<string,{teamId:string;role:Account['role']}>();
  private readonly infrastructureOwners = new Map<string,string>();
  private readonly core: MultiplayerCore;
  private readonly runWhenEmpty: boolean;

  constructor(core: MultiplayerCore, runWhenEmpty = false) {
    this.core = core;
    this.runWhenEmpty = runWhenEmpty;
    core.setTerritoryResolver?.((x,y)=>this.teamTerritory(x,y));
  }

  get tick() { return this.core.snapshotTick; }

  join(account: Account) {
    if (account.role === 'visitor') return 0;
    const {playerId} = account;
    const membership=this.membership.get(playerId);
    if(membership) Object.assign(account,membership);
    if (!this.sessions.has(playerId)) {
      this.sessions.set(playerId, {account,lastSeq:-1,receipts:new Map(),pending:[]});
    }
    this.sessions.get(playerId)!.account=account;
    this.core.join(playerId,account.teamId,account.role==='owner'||account.role==='admin');
    this.online.add(playerId);
    return this.sessions.get(playerId)!.lastSeq + 1;
  }

  disconnect(account: Account) {
    const {playerId} = account;
    if (!this.online.delete(playerId)) return;
    const session = this.sessions.get(playerId)!;
    session.pending = session.pending.filter(input => input.type === 'command');
    this.core.disconnect(playerId);
  }

  reject(requestId:string,code:Code): Response {
    return {v:VERSION,type:'reject',requestId,tick:this.tick,code};
  }

  submit(account:Account, value:unknown): Response | undefined {
    const input = parseCommand(value) ?? parseClaim(value) ?? parseMovementInput(value);
    if (!input) return this.reject('', 'INVALID');
    const requestId = input.type === 'command' ? input.requestId : '';
    if (!this.online.has(account.playerId)) return this.reject(requestId,'NO_PERMISSION');
    const session = this.sessions.get(account.playerId)!;
    if (input.type === 'command') {
      const fingerprint = JSON.stringify(input.payload);
      const receipt = session.receipts.get(requestId);
      if (receipt) return receipt.fingerprint === fingerprint ? receipt.response : this.reject(requestId,'CONFLICT');
      if (session.receipts.size >= MAX_REQUEST_IDS) return this.reject(requestId,'RATE_LIMIT');
      if (input.seq <= session.lastSeq || input.seq === Number.MAX_SAFE_INTEGER) return this.reject(requestId,'STALE');
      session.receipts.set(requestId,{fingerprint});
    } else if (input.seq <= session.lastSeq || input.seq === Number.MAX_SAFE_INTEGER) {
      return this.reject(requestId,'STALE');
    }
    session.lastSeq = input.seq;
    session.pending.push(input);
  }

  advance(reply:(playerId:string,response:Response)=>void) {
    for (const playerId of [...this.sessions.keys()].sort(compareIds)) {
      const session = this.sessions.get(playerId)!;
      for (const input of session.pending) {
        const response = this.apply(session.account,input);
        if (input.type === 'command') session.receipts.get(input.requestId)!.response = response;
        reply(playerId,response);
      }
      session.pending.length = 0;
    }
    if (this.online.size || this.runWhenEmpty) this.core.step();
  }

  publicWorld() {
    const state = this.core.snapshotWorld();
    return {
      players:state.players,
      deposits:state.deposits,
      territories:this.territories,
      facilities:(state.facilities??[]).map(({id,kind,x,y,rotation,enabled,teamId})=>({
        id,kind,x,y,rotation,enabled,teamId:teamId??this.owners.get(id),
      })),
    };
  }

  privateSnapshot(account:Account) {
    if (account.role === 'visitor') return;
    const snapshot = this.core.snapshotPlayer(account.playerId);
    const economy=snapshot.economy;
    return {
      ...snapshot,
      invitations:this.invitations.get(account.playerId)??[],
      drops:snapshot.drops?.filter(drop=>drop.teamId===account.teamId),
      production:snapshot.production.filter(event=>event.teamId===account.teamId),
      links:snapshot.links?.map(link=>(link.teamId??this.infrastructureOwners.get(`${link.item}:${link.x},${link.y}`))===account.teamId?link:{...link,stock:{},filter:undefined}),
      facilities:snapshot.facilities?.filter(facility => (facility.teamId??this.owners.get(facility.id)) === account.teamId),
      robots:snapshot.robots?{...snapshot.robots,jobs:Object.fromEntries(Object.entries(snapshot.robots.jobs)
        .filter(([,job])=>job.teamId===account.teamId))}:undefined,
      railway:snapshot.railway?{...snapshot.railway,
        stations:Object.fromEntries(Object.entries(snapshot.railway.stations).map(([id,station])=>
          [id,(snapshot.facilities?.find(facility=>facility.id===id)?.teamId??this.owners.get(id)??
            snapshot.railway?.tiles[`${station.x},${station.y}`]?.teamId)===account.teamId?station:{...station,input:{},output:{}}])),
        trains:Object.fromEntries(Object.entries(snapshot.railway.trains).map(([id,train])=>
          [id,this.infrastructureOwners.get(`train:${id}`)===account.teamId?train:{...train,cargo:{},marketLoad:undefined}]))}:undefined,
      economy:economy?{...economy,requests:{},freightReceipts:{},stations:Object.fromEntries(Object.entries(economy.stations).map(([id,station])=>
        [id,station.teamId===account.teamId?station:{...station,stock:{}}])),
        teams:Object.fromEntries(Object.entries(economy.teams).map(([id,team])=>[id,id===account.teamId?team:{...team,balance:0}]))}:undefined,
    };
  }

  checkpoint() {
    return {format:1,core:this.core.roomCheckpoint?.(),territories:this.territories,owners:[...this.owners],
      infrastructureOwners:[...this.infrastructureOwners],membership:[...this.membership],invitations:[...this.invitations],
      sessions:[...this.sessions].map(([id,session])=>({id,account:session.account,lastSeq:session.lastSeq,
        receipts:[...session.receipts].filter(([,receipt])=>!!receipt.response)}))};
  }

  restore(value:unknown) {
    if(!record(value)||value.format!==1||!Array.isArray(value.territories)||!Array.isArray(value.owners)||
      !Array.isArray(value.infrastructureOwners)||!Array.isArray(value.membership)||!Array.isArray(value.invitations)||!Array.isArray(value.sessions)) {
      throw new Error('Invalid authority checkpoint');
    }
    this.core.restoreRoom?.(value.core);
    this.territories.push(...value.territories);
    for(const [key,owner] of value.owners) this.owners.set(key,owner);
    for(const [key,owner] of value.infrastructureOwners) this.infrastructureOwners.set(key,owner);
    for(const [player,membership] of value.membership) this.membership.set(player,membership);
    for(const [player,invites] of value.invitations) this.invitations.set(player,invites);
    for(const session of value.sessions) this.sessions.set(session.id,{account:session.account,lastSeq:session.lastSeq,
      receipts:new Map(session.receipts),pending:[]});
  }

  private changeTeam(account:Account,teamId:string,role:Account['role']) {
    account.teamId=teamId;account.role=role;
    this.membership.set(account.playerId,{teamId,role});
    this.core.join(account.playerId,teamId,role==='owner'||role==='admin');
  }

  teamTerritory(x:number,y:number) {
    return this.territories.find(claim=>inRange(x,y,claim.x,claim.y,claim.radius))?.teamId;
  }

  private foreignTile(account:Account,x:number,y:number) {
    const team = this.teamTerritory(x,y);
    return team !== undefined && team !== account.teamId;
  }

  private foreignFootprint(account:Account, x:number,y:number,kind:string,rotation:number) {
    const {width,height}=facilitySize(kind,rotation);
    for (let dy=0;dy<height;dy++) for (let dx=0;dx<width;dx++) {
      if (this.foreignTile(account,x+dx,y+dy)) return true;
    }
    return false;
  }

  private claim(account:Account, requestId:string, {x,y}:Claim): Response {
    if (account.role !== 'owner' && account.role !== 'admin') return this.reject(requestId,'NO_PERMISSION');
    const player = this.core.snapshotPlayer(account.playerId).player;
    if (!player || !inRange(player.x,player.y,(x+.5)*UNITS_PER_TILE,(y+.5)*UNITS_PER_TILE,4*UNITS_PER_TILE)) {
      return this.reject(requestId,'OUT_OF_RANGE');
    }
    if (this.territories.some(other=>other.teamId === account.teamId
      ? other.x === x && other.y === y
      : inRange(x,y,other.x,other.y,other.radius+CLAIM_RADIUS))) {
      return this.reject(requestId,'CONFLICT');
    }
    const facilities = this.core.snapshotWorld().facilities ?? [];
    for (const facility of facilities) {
      if ((facility.teamId??this.owners.get(facility.id)) === account.teamId) continue;
      const {width,height}=facilitySize(facility.kind,facility.rotation);
      const nearestX=Math.min(facility.x+width-1, Math.max(facility.x,x));
      const nearestY=Math.min(facility.y+height-1, Math.max(facility.y,y));
      if (inRange(x,y,nearestX,nearestY,CLAIM_RADIUS)) return this.reject(requestId,'CONFLICT');
    }
    this.territories.push({teamId:account.teamId,x,y,radius:CLAIM_RADIUS});
    return {v:VERSION,type:'ack',requestId,tick:this.tick};
  }

  private allowed(account:Account, action:Action): boolean {
    if (action.action === 'gather') return !this.foreignTile(account,action.x,action.y);
    if (action.action === 'craft' || action.action === 'eat' || action.action === 'transfer' || action.action === 'drop') return true;
    if (action.action === 'recover') return this.core.snapshotWorld().drops?.some(drop=>drop.id===action.entityId&&drop.teamId===account.teamId)??false;
    const build = account.role === 'owner' || account.role === 'admin' || account.role === 'builder';
    if (action.action==='linkBuild'||action.action==='linkRemove'||action.action==='linkFilter'||
        action.action==='railBuild'||action.action==='railRemove') {
      if(!build||this.foreignTile(account,action.x,action.y)) return false;
      const key=`${'itemId' in action?action.itemId:'rail'}:${action.x},${action.y}`;
      if(action.action==='linkBuild'||action.action==='railBuild') return true;
      const world=this.core.snapshotWorld();
      const owner='itemId' in action
        ? world.links?.find(link=>link.item===action.itemId&&link.x===action.x&&link.y===action.y)?.teamId
        : world.railway?.tiles[`${action.x},${action.y}`]?.teamId;
      return (owner??this.infrastructureOwners.get(key))===account.teamId;
    }
    if(action.action==='railDock') {
      const owner=this.core.snapshotWorld().railway?.tiles[`${action.x},${action.y}`]?.teamId;
      if((owner??this.infrastructureOwners.get(`rail:${action.x},${action.y}`))!==account.teamId) return false;
    }
    if(action.action==='trainRoute' && this.infrastructureOwners.get(`train:${action.trainId}`)!==account.teamId) return false;
    if (action.action==='diplomacy'||action.action==='tradeCreate'||action.action==='tradeCancel'||action.action==='tradeMatch') return account.role==='owner'||account.role==='admin';
    if (action.action==='attack') return true;
    if (action.action === 'place') {
      return build && !this.foreignFootprint(account,action.x,action.y,action.kind,action.rotation);
    }

    if (!('entityId' in action)) return false;
    const facility = this.core.snapshotWorld().facilities?.find(entity=>entity.id === action.entityId);
    if (!facility || (facility.teamId??this.owners.get(facility.id)) !== account.teamId ||
        this.foreignFootprint(account,facility.x,facility.y,facility.kind,facility.rotation)) return false;
    if (action.action === 'supply' || action.action === 'unload' || action.action === 'withdraw') return true;
    if (action.action === 'rotate') return build && !this.foreignFootprint(account,facility.x,facility.y,facility.kind,action.rotation);
    return build;
  }

  private apply(account:Account,input:Mutation): Response {
    const {playerId,teamId} = account;
    if (input.type === 'input') return this.core.dispatchPlayer(playerId,input);
    const {requestId,payload} = input;
    if (payload.action === 'claim') return this.claim(account,requestId,payload);
    if(payload.action==='teamCreate') {
      const teams=this.core.snapshotWorld().economy?.teams;
      if(teams&&Object.hasOwn(teams,payload.teamId)) return this.reject(requestId,'CONFLICT');
      if(payload.teamId==='local'||[...this.sessions.values()].some(session=>session.account.teamId===payload.teamId)
        || this.territories.some(value=>value.teamId===payload.teamId) || [...this.owners.values()].includes(payload.teamId)) return this.reject(requestId,'CONFLICT');
      this.changeTeam(account,payload.teamId,'owner');
      return {v:VERSION,type:'ack',requestId,tick:this.tick};
    }
    if(payload.action==='teamInvite') {
      if(!['owner','admin'].includes(account.role)||!this.sessions.has(payload.playerId)) return this.reject(requestId,'NO_PERMISSION');
      const incoming=this.invitations.get(payload.playerId)??[];
      if(incoming.some(invite=>invite.teamId===account.teamId)||incoming.length>=16) return this.reject(requestId,'CONFLICT');
      incoming.push({teamId:account.teamId,role:payload.role});this.invitations.set(payload.playerId,incoming);
      return {v:VERSION,type:'ack',requestId,tick:this.tick};
    }
    if(payload.action==='teamAccept') {
      const incoming=this.invitations.get(playerId)??[];
      const invitation=incoming.find(value=>value.teamId===payload.teamId);
      if(!invitation) return this.reject(requestId,'NO_PERMISSION');
      this.changeTeam(account,invitation.teamId,invitation.role);
      this.invitations.delete(playerId);
      return {v:VERSION,type:'ack',requestId,tick:this.tick};
    }
    if (!this.allowed(account,payload)) return this.reject(requestId,'NO_PERMISSION');
    const response = this.core.dispatchPlayer(playerId,input);
    if (response.type === 'ack') {
      if (payload.action === 'place') this.owners.set(`${payload.x},${payload.y}`,teamId);
      if (payload.action === 'remove') this.owners.delete(payload.entityId);
      if (payload.action==='linkBuild'||payload.action==='railBuild') this.infrastructureOwners.set(
        `${'itemId' in payload?payload.itemId:'rail'}:${payload.x},${payload.y}`,teamId);
      if (payload.action==='linkRemove'||payload.action==='railRemove') this.infrastructureOwners.delete(
        `${'itemId' in payload?payload.itemId:'rail'}:${payload.x},${payload.y}`);
      if (payload.action==='trainBuild') this.infrastructureOwners.set(`train:${payload.trainId}`,teamId);
    }
    return response;
  }
}
