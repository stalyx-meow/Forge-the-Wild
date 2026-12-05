export const VERSION = 1;
export const TICK_RATE = 20;
export const MAX_BLUEPRINT_CHARS = 2_000_000;

export type Action =
  | { action:'claim';x:number;y:number }
  | { action:'teamCreate';teamId:string }
  | { action:'teamInvite';playerId:string;role:'builder'|'member' }
  | { action:'teamAccept';teamId:string }
  | { action:'tradeRegister';entityId:string;publicDepot:boolean }
  | { action:'tradeCreate';entityId:string;side:'buy'|'sell';itemId:string;amount:number;price:number }
  | { action:'tradeMatch';buyId:string;sellId:string;amount:number }
  | { action:'tradeCancel';orderId:string }
  | { action:'diplomacy';kind:'declareWar'|'offerTruce'|'offerAlliance';teamId:string }
  | { action:'attack';entityId:string }
  | { action:'railBuild' | 'railRemove'; x:number; y:number }
  | { action:'railDock'; entityId:string; x:number; y:number }
  | { action:'trainBuild' | 'trainRoute'; entityId:string; destination:string; itemId:string; amount:number; trainId:string }
  | { action:'blueprintPlace'; blueprint:string; entityId:string; x:number; y:number }
  | { action:'robotRemove' | 'robotRepair'; entityId:string; depotId:string }
  | { action:'linkBuild' | 'linkRemove'; itemId:string; x:number; y:number; rotation:number }
  | { action:'linkFilter'; itemId:string; x:number; y:number; filter:string }
  | { action: 'place'; kind:string; x:number; y:number; rotation:number }
  | { action: 'remove' | 'recover'; entityId:string }
  | { action:'drop'; slot:number; itemId:string; amount:number }
  | { action: 'supply' | 'unload' | 'withdraw'; entityId:string; itemId:string; amount:number }
  | { action:'setRecipe'; entityId:string; recipeId:string }
  | { action:'rotate'; entityId:string; rotation:number }
  | { action:'eat' }
  | { action: 'gather'; x: number; y: number }
  | { action: 'craft'; recipeId: string; amount: number }
  | { action: 'setEnabled'; entityId: string; enabled: boolean }
  | { action: 'transfer'; fromSlot: number; toSlot: number; amount: number };

export interface Command {
  v: 1;
  type: 'command';
  seq: number;
  requestId: string;
  payload: Action;
}

export type Reply =
  | { v: 1; type: 'ack'; requestId: string; tick: number }
  | { v: 1; type: 'reject'; requestId: string; tick: number; code:
      'INVALID' | 'NO_PERMISSION' | 'INSUFFICIENT' | 'CONFLICT' | 'RATE_LIMIT' | 'OUT_OF_RANGE' |
      'TERRAIN_BLOCKED' | 'FOOTPRINT_OCCUPIED' | 'PLAYER_IN_FOOTPRINT' | 'RECIPE_RUNNING' |
      'INPUT_FULL' | 'BACKPACK_FULL' | 'STATION_CONNECTED' | 'DEVICE_DESTROYED' };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const entity = (value:unknown):value is string => typeof value==='string' && /^-?\d{1,10},-?\d{1,10}$/.test(value);

const coordinate = (value:unknown):value is number => integer(value,-0x80000000,0x7fffffff);
function parseInfrastructure(payload:Record<string,unknown>,count:number):Action|undefined {
  const {action,x,y,rotation,entityId,itemId,filter,destination,trainId,amount,blueprint,depotId,
    teamId,playerId,role,kind,publicDepot,side,price,buyId,sellId,orderId}=payload;
  switch(action) {
    case 'teamCreate': case 'teamAccept':
      if(count===2&&id(teamId)) return {action,teamId};
      break;
    case 'teamInvite':
      if(count===3&&id(playerId)&&(role==='builder'||role==='member')) return {action,playerId,role};
      break;
    case 'tradeRegister':
      if(count===3&&entity(entityId)&&typeof publicDepot==='boolean') return {action,entityId,publicDepot};
      break;
    case 'tradeCreate':
      if(count===6&&entity(entityId)&&id(itemId)&&(side==='buy'||side==='sell')&&
        integer(amount,1,10000)&&integer(price,1,Number.MAX_SAFE_INTEGER)) return {action,entityId,side,itemId,amount,price};
      break;
    case 'tradeMatch':
      if(count===4&&id(buyId)&&id(sellId)&&integer(amount,1,10000)) return {action,buyId,sellId,amount};
      break;
    case 'tradeCancel':
      if(count===2&&id(orderId)) return {action,orderId};
      break;
    case 'diplomacy':
      if(count===3&&id(teamId)&&(kind==='declareWar'||kind==='offerTruce'||kind==='offerAlliance')) return {action,teamId,kind};
      break;
    case 'attack':
      if(count===2&&entity(entityId)) return {action,entityId};
      break;
    case 'railBuild': case 'railRemove':
      if(count===3&&coordinate(x)&&coordinate(y)) return {action,x,y};
      break;
    case 'railDock':
      if(count===4&&coordinate(x)&&coordinate(y)&&entity(entityId)) return {action,entityId,x,y};
      break;
    case 'trainBuild': case 'trainRoute':
      if(count===6&&entity(entityId)&&entity(destination)&&id(itemId)&&id(trainId)&&integer(amount,1,64)) {
        return {action,entityId,destination,itemId,amount,trainId};
      }
      break;
    case 'blueprintPlace':
      if(count===5&&coordinate(x)&&coordinate(y)&&entity(entityId)&&typeof blueprint==='string'&&
        blueprint.length>0&&blueprint.length<=MAX_BLUEPRINT_CHARS) return {action,x,y,entityId,blueprint};
      break;
    case 'robotRemove': case 'robotRepair':
      if(count===3&&entity(entityId)&&entity(depotId)) return {action,entityId,depotId};
      break;
    case 'linkBuild': case 'linkRemove':
      if(count===5&&id(itemId)&&coordinate(x)&&coordinate(y)&&integer(rotation,0,3)) return {action,itemId,x,y,rotation};
      break;
    case 'linkFilter':
      if(count===5&&id(itemId)&&coordinate(x)&&coordinate(y)&&(filter===''||id(filter))) return {action,itemId,x,y,filter};
      break;
  }
}

export function parseCommand(value: unknown): Command | undefined {
  if (!record(value) || Object.keys(value).length !== 5 || value.v !== VERSION ||
      value.type !== 'command' || !integer(value.seq, 0, Number.MAX_SAFE_INTEGER) ||
      !id(value.requestId) || !record(value.payload)) return;
  const { payload, seq, requestId } = value;
  const count = Object.keys(payload).length;
  let action: Action;
  if (count === 3 && payload.action === 'craft' && id(payload.recipeId) && integer(payload.amount, 1, 99)) {
    action = {action: 'craft', recipeId: payload.recipeId, amount: payload.amount};
  } else if (count === 3 && payload.action === 'setEnabled' && (id(payload.entityId) || entity(payload.entityId)) && typeof payload.enabled === 'boolean') {
    action = {action: 'setEnabled', entityId: payload.entityId, enabled: payload.enabled};
  } else if (count===5 && payload.action==='place' && id(payload.kind) &&
      integer(payload.x,-0x80000000,0x7fffffff) && integer(payload.y,-0x80000000,0x7fffffff) && integer(payload.rotation,0,3)) {
    action={action:'place',kind:payload.kind,x:payload.x,y:payload.y,rotation:payload.rotation};
  } else if (count===2 && (payload.action==='remove'||payload.action==='recover') && entity(payload.entityId)) {
    action={action:payload.action,entityId:payload.entityId};
  } else if (count===4 && payload.action==='drop' && integer(payload.slot,0,23) && id(payload.itemId) &&
      integer(payload.amount,1,10000)) {
    action={action:'drop',slot:payload.slot,itemId:payload.itemId,amount:payload.amount};
  } else if (count===4 && (payload.action==='supply'||payload.action==='unload'||payload.action==='withdraw') &&
      entity(payload.entityId) && id(payload.itemId) && integer(payload.amount,1,10000)) {
    action={action:payload.action,entityId:payload.entityId,itemId:payload.itemId,amount:payload.amount};
  } else if (count===3 && payload.action==='setRecipe' && entity(payload.entityId) && id(payload.recipeId)) {
    action={action:'setRecipe',entityId:payload.entityId,recipeId:payload.recipeId};
  } else if (count===3 && payload.action==='rotate' && entity(payload.entityId) && integer(payload.rotation,0,3)) {
    action={action:'rotate',entityId:payload.entityId,rotation:payload.rotation};
  } else if (count===1 && payload.action==='eat') {
    action={action:'eat'};
  } else if (count === 3 && payload.action === 'gather' &&
      integer(payload.x, -0x80000000, 0x7fffffff) && integer(payload.y, -0x80000000, 0x7fffffff)) {
    action = {action: 'gather', x: payload.x, y: payload.y};
  } else if (count === 4 && payload.action === 'transfer' && integer(payload.fromSlot, 0, 23) &&
      integer(payload.toSlot, 0, 23) && integer(payload.amount, 1, 10000)) {
    action = {action: 'transfer', fromSlot: payload.fromSlot, toSlot: payload.toSlot, amount: payload.amount};
  } else {
    const infrastructure=parseInfrastructure(payload,count);
    if(!infrastructure) return;
    action=infrastructure;
  }
  return {v: VERSION, type: 'command', seq, requestId, payload: action};
}

export interface MovementIntent {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
  sprint: boolean;
}

export interface MovementInput {
  v: typeof VERSION;
  type: 'input';
  seq: number;
  payload: MovementIntent;
}

const axis = (value: unknown): value is MovementIntent['x'] => value === -1 || value === 0 || value === 1;

export function parseMovementInput(value: unknown): MovementInput | undefined {
  if (!record(value) || Object.keys(value).length !== 4 || value.v !== VERSION ||
      value.type !== 'input' || !integer(value.seq, 0, Number.MAX_SAFE_INTEGER) || !record(value.payload)) return;
  const {x,y,sprint} = value.payload;
  if (Object.keys(value.payload).length !== 3 || !axis(x) || !axis(y) || typeof sprint !== 'boolean') return;
  return {v: VERSION, type:'input', seq:value.seq, payload:{x,y,sprint}};
}
