import { items } from '@ie/content';
import { TICK_RATE } from '@ie/protocol';
import { addStock, amountIn } from './facilities.ts';
import type { Stock } from './facilities.ts';

export interface EconomyTeam { id: string; balance: number; online: number }
export interface TradeStation { id: string; teamId: string | null; stock: Stock }
export interface OrderTerms { stationId: string; item: string; amount: number; unitPrice: number; expiresAt: number }
export interface TradeOrder extends OrderTerms {
  id: string;
  teamId: string | null;
  side: 'buy' | 'sell';
  remaining: number;
  status: 'open' | 'matched' | 'expired' | 'cancelled';
}
export interface Shipment {
  id: string;
  buyerTeamId: string | null;
  sellerTeamId: string;
  originId: string;
  destinationId: string;
  item: string;
  unitPrice: number;
  reserved: number;
  inTransit: number;
  delivered: number;
  carrierId: string | null;
  expiresAt: number;
  status: 'active' | 'complete' | 'expired';
}
export type DiplomaticStatus = 'neutral' | 'allied' | 'preparing' | 'war' | 'truce';
interface Relation {
  teamIds: [string, string];
  status: DiplomaticStatus;
  startsAt: number | null;
  truceOfferedBy: string | null;
  allianceOfferedBy: string | null;
}
export interface DiplomacyNotice {
  teamIds: [string, string];
  kind: 'warDeclared' | 'warStarted' | 'truceOffered' | 'truceAgreed' | 'allianceOffered' | 'allianceAgreed';
  tick: number;
  effectiveAt: number;
}
export type EconomyResult = { ok: true; id?: string } | { ok: false; code: 'INVALID' | 'NO_PERMISSION' | 'INSUFFICIENT' | 'CONFLICT' | 'STALE' };
interface Receipt { signature: string; result: EconomyResult }
export interface EconomyState {
  tick: number;
  preparationTicks: number;
  shipmentTicks: number;
  nextId: number;
  currencyIssued: number;
  publicLiability: number;
  teams: Record<string, EconomyTeam>;
  stations: Record<string, TradeStation>;
  orders: Record<string, TradeOrder>;
  shipments: Record<string, Shipment>;
  relations: Record<string, Relation>;
  notices: DiplomacyNotice[];
  requests: Record<string, Receipt>;
  freightReceipts: Record<string, Receipt>;
}
export interface EconomyActor { teamId: string; actorId?: string; finance: boolean; diplomacy: boolean }
export type EconomyCommand =
  | ({ kind: 'orderCreate'; side: 'buy' | 'sell' } & OrderTerms)
  | { kind: 'orderCancel'; orderId: string }
  | { kind: 'orderMatch'; buyOrderId: string; sellOrderId: string; amount: number }
  | { kind: 'declareWar' | 'offerTruce' | 'offerAlliance'; targetTeamId: string };
export interface FreightProgress {
  kind: 'load' | 'deliver' | 'return';
  shipmentId: string;
  carrierId: string;
  stationId: string;
  amount: number;
}

const invalid = { ok: false, code: 'INVALID' } as const;
const denied = { ok: false, code: 'NO_PERMISSION' } as const;
const insufficient = { ok: false, code: 'INSUFFICIENT' } as const;
const conflict = { ok: false, code: 'CONFLICT' } as const;
const stale = { ok: false, code: 'STALE' } as const;
const success = { ok: true } as const;
const nonNegative = (value: number) => Number.isSafeInteger(value) && value >= 0;
const positive = (value: number) => nonNegative(value) && value > 0;
const validId = (value: string) => typeof value === 'string' && value.length > 0 && value.length <= 128;
const own = <T>(record: Record<string, T>, id: string): T | undefined => Object.hasOwn(record, id) ? record[id] : undefined;
const defaultTicks = 30 * 60 * TICK_RATE;

export function createEconomy(
  teams: readonly (Omit<EconomyTeam, 'online'> & { online?: number })[],
  stations: readonly TradeStation[],
  { preparationTicks = defaultTicks, shipmentTicks = defaultTicks } = {},
): EconomyState {
  const state: EconomyState = {
    tick: 0, preparationTicks, shipmentTicks, nextId: 1, currencyIssued: 0, publicLiability: 0,
    teams: Object.fromEntries(teams.map(team => [team.id, { ...team, online: team.online ?? 0 }])),
    stations: Object.fromEntries(stations.map(station => [station.id, { ...station, stock: { ...station.stock } }])),
    orders: {}, shipments: {}, relations: {}, notices: [], requests: {}, freightReceipts: {},
  };
  if (!positive(preparationTicks) || !positive(shipmentTicks) ||
      Object.keys(state.teams).length !== teams.length || Object.keys(state.stations).length !== stations.length) {
    throw new RangeError('Invalid economy configuration');
  }
  for (const team of Object.values(state.teams)) {
    state.currencyIssued += team.balance;
    if (!validId(team.id) || !nonNegative(team.balance) || !nonNegative(team.online) || !nonNegative(state.currencyIssued)) {
      throw new RangeError('Invalid team account');
    }
  }
  const itemTotals: Stock = {};
  for (const station of Object.values(state.stations)) {
    if (!validId(station.id) || (station.teamId !== null && !own(state.teams, station.teamId))) {
      throw new RangeError('Invalid station ownership');
    }
    for (const [item, amount] of Object.entries(station.stock)) {
      if (!items.has(item) || !nonNegative(amount) || !nonNegative(amountIn(itemTotals, item) + amount)) {
        throw new RangeError('Invalid station inventory');
      }
      addStock(itemTotals, item, amount);
    }
  }
  return state;
}

function createOrder(state: EconomyState, teamId: string | null, side: TradeOrder['side'], terms: OrderTerms): EconomyResult {
  const { stationId, item, amount, unitPrice, expiresAt } = terms;
  const value = amount * unitPrice;
  if (!items.has(item) || !positive(amount) || !positive(unitPrice) || !positive(value) ||
      !positive(expiresAt) || expiresAt <= state.tick) return invalid;
  const station = own(state.stations, stationId);
  if (!station || station.teamId !== teamId) return denied;
  if (side === 'sell') {
    if (amountIn(station.stock, item) < amount) return insufficient;
    addStock(station.stock, item, -amount);
  } else if (teamId === null) {
    if (!nonNegative(state.currencyIssued + state.publicLiability + value)) return invalid;
    state.publicLiability += value;
  } else {
    if (state.teams[teamId].balance < value) return insufficient;
    state.teams[teamId].balance -= value;
  }
  const id = `order-${state.nextId++}`;
  state.orders[id] = { id, teamId, side, stationId, item, amount, unitPrice, expiresAt, remaining: amount, status: 'open' };
  return { ok: true, id };
}

/** Trusted authority entry point for public buy orders. Currency is issued on unloading. */
export function createPublicOrder(state: EconomyState, terms: OrderTerms): EconomyResult {
  return createOrder(state, null, 'buy', terms);
}

function closeOrder(state: EconomyState, order: TradeOrder, status: 'expired' | 'cancelled') {
  if (order.side === 'sell') {
    addStock(state.stations[order.stationId].stock, order.item, order.remaining);
  } else {
    refundMoney(state, order.teamId, order.remaining * order.unitPrice);
  }
  order.remaining = 0;
  order.status = status;
}

function refundMoney(state: EconomyState, teamId: string | null, amount: number) {
  if (teamId === null) state.publicLiability -= amount;
  else state.teams[teamId].balance += amount;
}

function matchOrders(state: EconomyState, actor: EconomyActor, command: Extract<EconomyCommand, { kind: 'orderMatch' }>): EconomyResult {
  const bid = own(state.orders, command.buyOrderId);
  const ask = own(state.orders, command.sellOrderId);
  const { amount } = command;
  const expiresAt = state.tick + state.shipmentTicks;
  if (bid?.side !== 'buy' || ask?.side !== 'sell' || ask.teamId === null || bid.teamId === ask.teamId ||
      bid.item !== ask.item || bid.unitPrice < ask.unitPrice || !positive(amount) || !positive(expiresAt)) return invalid;
  if (actor.teamId !== bid.teamId && actor.teamId !== ask.teamId) return denied;
  if (bid.status !== 'open' || ask.status !== 'open') return stale;
  if (amount > Math.min(bid.remaining, ask.remaining)) return insufficient;

  for (const order of [bid, ask]) {
    order.remaining -= amount;
    if (order.remaining === 0) order.status = 'matched';
  }
  refundMoney(state, bid.teamId, amount * (bid.unitPrice - ask.unitPrice));
  const id = `shipment-${state.nextId++}`;
  state.shipments[id] = {
    id, buyerTeamId: bid.teamId, sellerTeamId: ask.teamId, originId: ask.stationId, destinationId: bid.stationId,
    item: ask.item, unitPrice: ask.unitPrice, reserved: amount, inTransit: 0, delivered: 0,
    carrierId: null, expiresAt, status: 'active',
  };
  return { ok: true, id };
}

function withReceipt(
  receipts: Record<string, Receipt>, key: string, signature: string, perform: () => EconomyResult,
): EconomyResult {
  const previous = own(receipts, key);
  if (previous) return previous.signature === signature ? { ...previous.result } : conflict;
  const result = perform();
  receipts[key] = { signature, result: { ...result } };
  return result;
}

function commandSignature(command: EconomyCommand): string {
  switch (command.kind) {
    case 'orderCreate':
      return JSON.stringify([command.kind, command.side, command.stationId, command.item, command.amount, command.unitPrice, command.expiresAt]);
    case 'orderCancel':
      return JSON.stringify([command.kind, command.orderId]);
    case 'orderMatch':
      return JSON.stringify([command.kind, command.buyOrderId, command.sellOrderId, command.amount]);
    default:
      return JSON.stringify([command.kind, command.targetTeamId]);
  }
}

/** Accepts the authority's authenticated actor and a schema-validated client intent. */
export function applyEconomyCommand(state: EconomyState, actor: EconomyActor, requestId: string, command: EconomyCommand): EconomyResult {
  if (!validId(requestId) || (actor.actorId !== undefined && !validId(actor.actorId))) return invalid;
  if (!own(state.teams, actor.teamId)) return denied;
  const financeCommand = command.kind === 'orderCreate' || command.kind === 'orderCancel' || command.kind === 'orderMatch';
  if (!(financeCommand ? actor.finance : actor.diplomacy)) return denied;
  return withReceipt(state.requests, JSON.stringify([actor.teamId, actor.actorId, requestId]), commandSignature(command), () => {
    switch (command.kind) {
      case 'orderCreate':
        return createOrder(state, actor.teamId, command.side, command);
      case 'orderCancel': {
        const order = own(state.orders, command.orderId);
        if (!order || order.teamId !== actor.teamId) return denied;
        if (order.status !== 'open') return stale;
        closeOrder(state, order, 'cancelled');
        return success;
      }
      case 'orderMatch':
        return matchOrders(state, actor, command);
      default:
        return changeDiplomacy(state, actor.teamId, command);
    }
  });
}

/** The authority emits this only after verifying the carrier and dock in the logistics tick. */
export function processFreight(state: EconomyState, receiptId: string, progress: FreightProgress): EconomyResult {
  const { kind, shipmentId, stationId, carrierId, amount } = progress;
  if (!validId(receiptId) || !validId(carrierId) || !positive(amount)) return invalid;
  const key = JSON.stringify([receiptId]);
  const signature = JSON.stringify([kind, shipmentId, stationId, carrierId, amount]);
  return withReceipt(state.freightReceipts, key, signature, () => {
    const shipment = own(state.shipments, shipmentId);
    if (!shipment) return invalid;
    const requiredStatus = kind === 'return' ? 'expired' : 'active';
    if (shipment.status !== requiredStatus) return stale;
    if (stationId !== (kind === 'deliver' ? shipment.destinationId : shipment.originId)) return denied;
    if (shipment.carrierId !== null && shipment.carrierId !== carrierId) return denied;
    if (kind === 'load') {
      if (amount > shipment.reserved) return insufficient;
      shipment.reserved -= amount;
      shipment.inTransit += amount;
      shipment.carrierId = carrierId;
      return success;
    }
    if (amount > shipment.inTransit) return insufficient;
    shipment.inTransit -= amount;
    if (shipment.inTransit === 0) shipment.carrierId = null;
    addStock(state.stations[stationId].stock, shipment.item, amount);
    if (kind === 'deliver') {
      shipment.delivered += amount;
      const payment = amount * shipment.unitPrice;
      state.teams[shipment.sellerTeamId].balance += payment;
      if (shipment.buyerTeamId === null) {
        state.currencyIssued += payment;
        state.publicLiability -= payment;
      }
      if (shipment.inTransit === 0 && shipment.reserved === 0) shipment.status = 'complete';
    }
    return success;
  });
}

function pair(teamId: string, otherTeamId: string): [string, string] {
  return teamId < otherTeamId ? [teamId, otherTeamId] : [otherTeamId, teamId];
}

export function getDiplomaticStatus(state: EconomyState, teamId: string, otherTeamId: string): DiplomaticStatus {
  return state.relations[JSON.stringify(pair(teamId, otherTeamId))]?.status ?? 'neutral';
}

function changeDiplomacy(
  state: EconomyState, teamId: string, command: Extract<EconomyCommand, { targetTeamId: string }>,
): EconomyResult {
  const target = command.targetTeamId;
  if (teamId === target || !own(state.teams, target)) return invalid;
  const teamIds = pair(teamId, target);
  const key = JSON.stringify(teamIds);
  const relation = state.relations[key] ?? {
    teamIds, status: 'neutral', startsAt: null, truceOfferedBy: null, allianceOfferedBy: null,
  };
  let kind: DiplomacyNotice['kind'];
  let effectiveAt = state.tick;
  switch (command.kind) {
    case 'declareWar':
      if (relation.status === 'preparing' || relation.status === 'war') return conflict;
      effectiveAt += state.preparationTicks;
      if (!positive(effectiveAt)) return invalid;
      relation.status = 'preparing';
      relation.startsAt = effectiveAt;
      relation.truceOfferedBy = null;
      relation.allianceOfferedBy = null;
      kind = 'warDeclared';
      break;
    case 'offerTruce':
      if (relation.status !== 'war' && relation.status !== 'preparing') return conflict;
      if (relation.truceOfferedBy === teamId) return conflict;
      if (relation.truceOfferedBy) {
        relation.status = 'truce';
        relation.startsAt = null;
        relation.truceOfferedBy = null;
        kind = 'truceAgreed';
      } else {
        relation.truceOfferedBy = teamId;
        kind = 'truceOffered';
      }
      break;
    case 'offerAlliance':
      if (relation.status !== 'neutral' && relation.status !== 'truce') return conflict;
      if (relation.allianceOfferedBy === teamId) return conflict;
      if (relation.allianceOfferedBy) {
        relation.status = 'allied';
        relation.allianceOfferedBy = null;
        kind = 'allianceAgreed';
      } else {
        relation.allianceOfferedBy = teamId;
        kind = 'allianceOffered';
      }
      break;
  }
  state.relations[key] = relation;
  state.notices.push({ teamIds, kind, tick: state.tick, effectiveAt });
  return success;
}

export function advanceEconomy(state: EconomyState, tick: number) {
  if (!nonNegative(tick) || tick < state.tick) throw new RangeError('Invalid economy tick');
  state.tick = tick;
  const starting = Object.entries(state.relations)
    .filter((entry): entry is [string, Relation & { startsAt: number }] => {
      const relation = entry[1];
      return relation.status === 'preparing' && relation.startsAt !== null && relation.startsAt <= tick;
    })
    .sort(([leftKey, left], [rightKey, right]) =>
      left.startsAt - right.startsAt || (leftKey < rightKey ? -1 : Number(leftKey > rightKey)));
  for (const [, relation] of starting) {
    const startsAt = relation.startsAt;
    relation.status = 'war';
    state.relations[JSON.stringify(relation.teamIds)].startsAt = null;
    state.notices.push({ teamIds: relation.teamIds, kind: 'warStarted', tick: startsAt, effectiveAt: startsAt });
  }
  for (const order of Object.values(state.orders)) {
    if (order.status === 'open' && order.expiresAt <= tick) closeOrder(state, order, 'expired');
  }
  for (const shipment of Object.values(state.shipments)) {
    if (shipment.status !== 'active' || shipment.expiresAt > tick) continue;
    refundMoney(state, shipment.buyerTeamId, (shipment.reserved + shipment.inTransit) * shipment.unitPrice);
    addStock(state.stations[shipment.originId].stock, shipment.item, shipment.reserved);
    shipment.reserved = 0;
    shipment.status = 'expired';
  }
}

/** Set from authenticated team sessions before resolving hostile effects. */
export function setEconomyOnline(state: EconomyState, teamId: string, online: number) {
  const team = own(state.teams, teamId);
  if (!team || !nonNegative(online)) throw new RangeError('Invalid team presence');
  team.online = online;
}

export function canDamageEconomyAsset(
  state: EconomyState, source: { kind: 'native' } | { kind: 'player'; teamId: string }, targetTeamId: string,
): boolean {
  const target = own(state.teams, targetTeamId);
  if (!target) return false;
  if (source.kind === 'native') return true;
  return target.online > 0 && source.teamId !== targetTeamId && own(state.teams, source.teamId) !== undefined &&
    getDiplomaticStatus(state, source.teamId, targetTeamId) === 'war';
}
