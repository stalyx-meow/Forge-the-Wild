import { expect, it } from 'vitest';
import type { Action } from '../packages/protocol/src/index.ts';
import { createWorld } from '../packages/world/src/index.ts';
import { makeFacility } from '../packages/simulation/src/facilities.ts';
import { Simulation } from '../packages/simulation/src/index.ts';
import { dockStation } from '../packages/simulation/src/infrastructure.ts';
import { makeLink } from '../packages/simulation/src/networks.ts';
import { addRailTrain, placeRailTile } from '../packages/simulation/src/railway.ts';

const world = {
  ...createWorld(285),
  tile: (x: number, y: number) => ({ x, y, terrain: 'grassland' as const, variation: 0, resource: null }),
};
const origin = '0,-3';
const destination = '35,-3';
const turret = '35,0';

function shift(sim: Simulation, tick: number) {
  while (sim.snapshotTick < tick) sim.step();
}

function order(sim: Simulation, batch: number) {
  const issue = (requestId: string, payload: Action) =>
    sim.dispatch('operator', { v: 1, type: 'command', seq: batch, requestId, payload });
  expect(issue(`sale-${batch}`, {
    action: 'tradeCreate', side: 'sell', entityId: origin, itemId: 'iron_ingot', amount: 8, price: 12,
  }).type).toBe('ack');
  const { orders } = sim.snapshot().economy!;
  const buy = Object.values(orders).find(row => row.side === 'buy' && row.item === 'iron_ingot' && row.status === 'open')!;
  const sell = Object.values(orders).find(row => row.side === 'sell' && row.item === 'iron_ingot' && row.status === 'open')!;
  expect(issue(`match-${batch}`, { action: 'tradeMatch', buyId: buy.id, sellId: sell.id, amount: 8 }).type).toBe('ack');
}

it('conserves produced iron and freight payments across a long defense run and an in-transit reload', () => {
  const sim = new Simulation(world, undefined, { primitive: true, keepInventory: true });
  const save = sim.expeditionSave();
  const furnace = makeFacility('furnace', -3, -3, 0);
  furnace.input = { iron_ore: 64, charcoal: 32 };
  const source = makeFacility('rail_station', 0, -3, 0);
  const publicDepot = makeFacility('rail_station', 35, -3, 0);
  const guard = makeFacility('turret', 35, 0, 0);
  guard.input = { turret_ammo: 16 };
  save.facilities = [furnace, source, publicDepot, guard, makeFacility('solar_panel', 32, 1, 0)];
  save.links = [makeLink('item_pipe', -1, -3, 1), makeLink('power_line', 34, 1, 0), makeLink('power_line', 35, 1, 0)];
  const railway = save.railway!;
  for (let x = 0; x <= 35; x++) expect(placeRailTile(railway, x, -4)).toBe(true);
  expect(dockStation(railway, source, 0, -4)).toBe(true);
  expect(dockStation(railway, publicDepot, 35, -4)).toBe(true);
  expect(addRailTrain(railway, {
    id: 'freight', stationId: origin, capacity: 4, stops: [{ stationId: origin }, { stationId: destination }],
  })).toBe(true);
  save.economy!.stations = {
    [origin]: { id: origin, teamId: 'local', stock: {} },
    [destination]: { id: destination, teamId: null, stock: {} },
  };
  sim.restoreExpedition(save);

  shift(sim, 1500);
  order(sim, 0);
  for (let remaining = 300; remaining > 0 && sim.snapshot().railway!.trains.freight.marketLoad === 0; remaining--) sim.step();
  const loaded = sim.snapshot();
  expect(loaded.railway!.trains.freight.marketLoad).toBe(4);
  expect(Object.values(loaded.economy!.shipments)[0]).toMatchObject({ delivered: 0, inTransit: 4, reserved: 4 });
  expect(loaded.economy!.teams.local.balance).toBe(0);
  const restored = new Simulation(world, undefined, { primitive: true, keepInventory: true });
  restored.restoreExpedition(JSON.parse(JSON.stringify(sim.expeditionSave())));

  for (const run of [sim, restored]) {
    for (let batch = 1; batch <= 3; batch++) {
      shift(run, 1500 + batch * 1500);
      const economy = run.snapshot().economy!;
      expect(economy.teams.local.balance).toBe(batch * 8 * 12);
      order(run, batch);
    }
    shift(run, 96_080);
    const result = run.snapshot();
    const economy = result.economy!;
    expect(result.facilities!.find(facility => facility.id === furnace.id)).toMatchObject({ input: {}, output: {}, job: null });
    expect(result.facilities!.find(facility => facility.id === origin)!.output).toEqual({});
    expect(Object.values(economy.shipments).map(shipment => ({
      delivered: shipment.delivered, inTransit: shipment.inTransit, reserved: shipment.reserved, status: shipment.status,
    }))).toEqual(Array.from({ length: 4 }, () => ({ delivered: 8, inTransit: 0, reserved: 0, status: 'complete' })));
    expect(economy.teams.local.balance).toBe(384);
    expect(economy.currencyIssued).toBe(384);
    expect(Object.values(economy.orders).filter(row => row.status === 'open').map(row => row.item).sort())
      .toEqual(['iron_ingot', 'steel']);
    expect(result.railway!.trains.freight.marketLoad).toBe(0);
    expect(result.defense).toMatchObject({ wave: 4, nextCreature: 5, creatures: {} });
    expect(result.facilities!.find(facility => facility.id === turret)).toMatchObject({ input: { turret_ammo: 8 }, enabled: true });
    expect(result.facilities!.every(facility => facility.enabled)).toBe(true);
  }
  expect(restored.expeditionSave()).toEqual(sim.expeditionSave());
}, 15_000);
