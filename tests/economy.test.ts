import { describe, expect, it } from 'vitest';
import {
  advanceEconomy, applyEconomyCommand, canDamageEconomyAsset, createEconomy,
  createPublicOrder, getDiplomaticStatus, processFreight, setEconomyOnline,
} from '../packages/simulation/src/economy.ts';
import type { EconomyCommand, EconomyResult } from '../packages/simulation/src/economy.ts';

const buyer = { teamId: 'buyer', finance: true, diplomacy: true };
const seller = { teamId: 'seller', finance: true, diplomacy: true };
const origin = { id: 'mine', teamId: 'seller', stock: { iron_ore: 10 } };
const destination = { id: 'port', teamId: 'buyer', stock: {} };

function setup() {
  return createEconomy([{ id: 'buyer', balance: 100 }, { id: 'seller', balance: 0 }],
    [origin, destination, { id: 'public', teamId: null, stock: {} }], { preparationTicks: 3, shipmentTicks: 5 });
}

function buy() {
  return { kind: 'orderCreate', side: 'buy', stationId: 'port', item: 'iron_ore', amount: 8, unitPrice: 5, expiresAt: 20 } as const;
}

function sell() {
  return { ...buy(), side: 'sell', stationId: 'mine', amount: 6, unitPrice: 4 } as const;
}

function resultId(result: EconomyResult) {
  if (!result.ok || !result.id) throw new Error(JSON.stringify(result));
  return result.id;
}

function matched(state: ReturnType<typeof setup>) {
  const command = (actor: typeof buyer, id: string, value: EconomyCommand) => applyEconomyCommand(state, actor, id, value);
  const bid = resultId(command(buyer, 'bid', buy()));
  const ask = resultId(command(seller, 'ask', sell()));
  const shipmentId = resultId(command(buyer, 'match', { kind: 'orderMatch', buyOrderId: bid, sellOrderId: ask, amount: 6 }));
  return { bid, ask, shipmentId };
}

describe('market custody', () => {
  it('reserves inventory and funds, settles only physically loaded cargo and survives retries after JSON restore', () => {
    const state = setup();
    const { shipmentId } = matched(state);
    expect(state.teams.buyer.balance).toBe(66);
    expect(state.teams.seller.balance).toBe(0);
    expect(state.stations.mine.stock.iron_ore).toBe(4);
    expect(processFreight(state, 'early', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'port', amount: 1 })).toMatchObject({ ok: false });
    expect(processFreight(state, 'load', { kind: 'load', shipmentId, carrierId: 'train', stationId: 'mine', amount: 4 }).ok).toBe(true);
    expect(processFreight(state, 'wrong', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'mine', amount: 1 }).ok).toBe(false);
    const receipt = { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'port', amount: 2 } as const;
    expect(processFreight(state, 'dock', receipt).ok).toBe(true);
    const restored: typeof state = JSON.parse(JSON.stringify(state));
    expect(processFreight(restored, 'dock', receipt).ok).toBe(true);
    expect(processFreight(restored, 'dock', { ...receipt, amount: 1 })).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(restored.teams.seller.balance).toBe(8);
    expect(restored.stations.port.stock.iron_ore).toBe(2);
    expect(restored.shipments[shipmentId]).toMatchObject({ delivered: 2, inTransit: 2, reserved: 2 });
  });

  it('refunds timed-out escrow and leaves loaded stock in seller custody until physically returned', () => {
    const state = setup();
    const { bid, shipmentId } = matched(state);
    processFreight(state, 'load', { kind: 'load', shipmentId, carrierId: 'train', stationId: 'mine', amount: 4 });
    processFreight(state, 'dock', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'port', amount: 2 });
    advanceEconomy(state, 5);
    expect(state.shipments[shipmentId]).toMatchObject({ status: 'expired', sellerTeamId: 'seller', inTransit: 2, reserved: 0 });
    expect(state.teams.buyer.balance).toBe(82);
    expect(state.stations.mine.stock.iron_ore).toBe(6);
    expect(processFreight(state, 'late', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'port', amount: 2 }).ok).toBe(false);
    expect(processFreight(state, 'returned', { kind: 'return', shipmentId, carrierId: 'train', stationId: 'mine', amount: 2 }).ok).toBe(true);
    expect(state.stations.mine.stock.iron_ore).toBe(8);
    expect(applyEconomyCommand(state, seller, 'bad-cancel', { kind: 'orderCancel', orderId: bid })).toMatchObject({ ok: false, code: 'NO_PERMISSION' });
    expect(applyEconomyCommand(state, buyer, 'cancel', { kind: 'orderCancel', orderId: bid }).ok).toBe(true);
    expect(state.teams.buyer.balance + state.teams.seller.balance).toBe(100);
  });

  it('rejects competing matches and unloading by a different carrier', () => {
    const state = setup();
    const { ask, bid, shipmentId } = matched(state);
    expect(applyEconomyCommand(state, seller, 'match-again', { kind: 'orderMatch', buyOrderId: bid, sellOrderId: ask, amount: 1 }))
      .toMatchObject({ ok: false, code: 'STALE' });
    expect(processFreight(state, 'load', { kind: 'load', shipmentId, carrierId: 'train', stationId: 'mine', amount: 6 }).ok).toBe(true);
    expect(processFreight(state, 'wrong-train', { kind: 'deliver', shipmentId, carrierId: 'other', stationId: 'port', amount: 6 }))
      .toMatchObject({ ok: false, code: 'NO_PERMISSION' });
    expect(processFreight(state, 'dock', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'port', amount: 6 }).ok).toBe(true);
    expect(state.shipments[shipmentId].status).toBe('complete');
    expect(state.teams.seller.balance).toBe(24);
  });

  it('mints public procurement currency only for delivered inventory', () => {
    const state = setup();
    const bid = resultId(createPublicOrder(state, { stationId: 'public', item: 'iron_ore', amount: 4, unitPrice: 5, expiresAt: 10 }));
    const ask = resultId(applyEconomyCommand(state, seller, 'sale', sell()));
    const shipmentId = resultId(applyEconomyCommand(state, seller, 'match', { kind: 'orderMatch', buyOrderId: bid, sellOrderId: ask, amount: 4 }));
    expect(state.teams.seller.balance).toBe(0);
    processFreight(state, 'load', { kind: 'load', shipmentId, carrierId: 'train', stationId: 'mine', amount: 4 });
    expect(processFreight(state, 'dock', { kind: 'deliver', shipmentId, carrierId: 'train', stationId: 'public', amount: 4 }).ok).toBe(true);
    expect(state.teams.seller.balance).toBe(16);
    expect(state.stations.public.stock.iron_ore).toBe(4);
  });

  it('validates finances, station ownership and duplicate spending', () => {
    const state = setup();
    expect(applyEconomyCommand(state, { ...buyer, finance: false }, 'forbidden', buy())).toMatchObject({ ok: false, code: 'NO_PERMISSION' });
    expect(applyEconomyCommand(state, buyer, 'foreign', { ...buy(), stationId: 'mine' })).toMatchObject({ ok: false, code: 'NO_PERMISSION' });
    const result = applyEconomyCommand(state, buyer, 'bid', buy());
    expect(applyEconomyCommand(state, buyer, 'bid', buy())).toEqual(result);
    expect(state.teams.buyer.balance).toBe(60);
    expect(applyEconomyCommand(state, buyer, 'expensive', { ...buy(), amount: 13 })).toMatchObject({ ok: false, code: 'INSUFFICIENT' });
    expect(applyEconomyCommand(state, buyer, 'bad-price', { ...buy(), unitPrice: 0.5 })).toMatchObject({ ok: false, code: 'INVALID' });
    advanceEconomy(state, 20);
    expect(state.teams.buyer.balance).toBe(100);
  });
});

describe('diplomatic protection', () => {
  it('activates simultaneous declarations in stable team order', () => {
    const state = createEconomy([{ id: 'a', balance: 0 }, { id: 'b', balance: 0 }, { id: 'c', balance: 0 }], [], { preparationTicks: 2 });
    const actor = { ...buyer, teamId: 'a' };
    applyEconomyCommand(state, actor, 'c', { kind: 'declareWar', targetTeamId: 'c' });
    applyEconomyCommand(state, actor, 'b', { kind: 'declareWar', targetTeamId: 'b' });
    advanceEconomy(state, 2);
    expect(state.notices.filter(notice => notice.kind === 'warStarted').map(notice => notice.teamIds)).toEqual([['a', 'b'], ['a', 'c']]);
  });

  it('waits through preparation, protects offline assets immediately, and requires bilateral truce', () => {
    const state = setup();
    const attacker = { kind: 'player', teamId: 'buyer' } as const;
    setEconomyOnline(state, 'seller', 1);
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(false);
    expect(applyEconomyCommand(state, { ...buyer, diplomacy: false }, 'blocked', { kind: 'declareWar', targetTeamId: 'seller' })).toMatchObject({ ok: false, code: 'NO_PERMISSION' });
    expect(applyEconomyCommand(state, buyer, 'declare', { kind: 'declareWar', targetTeamId: 'seller' }).ok).toBe(true);
    expect(getDiplomaticStatus(state, 'seller', 'buyer')).toBe('preparing');
    advanceEconomy(state, 2);
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(false);
    advanceEconomy(state, 3);
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(true);
    setEconomyOnline(state, 'seller', 0);
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(false);
    expect(canDamageEconomyAsset(state, { kind: 'native' }, 'seller')).toBe(true);
    setEconomyOnline(state, 'seller', 1);
    expect(applyEconomyCommand(state, buyer, 'offer', { kind: 'offerTruce', targetTeamId: 'seller' }).ok).toBe(true);
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(true);
    expect(applyEconomyCommand(state, seller, 'accept', { kind: 'offerTruce', targetTeamId: 'buyer' }).ok).toBe(true);
    expect(getDiplomaticStatus(state, 'seller', 'buyer')).toBe('truce');
    expect(canDamageEconomyAsset(state, attacker, 'seller')).toBe(false);
  });
});
