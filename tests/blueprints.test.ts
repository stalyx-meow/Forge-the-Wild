import { describe, expect, it } from 'vitest';
import {
  cancelRobotJob, captureBlueprint, createRobotQueue, decodeBlueprint, encodeBlueprint, enqueueRobotJob, stepRobotJobs,
} from '../packages/simulation/src/blueprints.ts';
import type { RobotRules, RobotWorld } from '../packages/simulation/src/blueprints.ts';
import { makeFacility } from '../packages/simulation/src/facilities.ts';
import { makeLink } from '../packages/simulation/src/networks.ts';
import { addRailStation, createRailway, placeRailTile } from '../packages/simulation/src/railway.ts';

const rules: RobotRules = {
  authorize: team => team === 'orange',
  buildable: () => true,
  railCost: { steel: 1 },
  repairCost: { steel_plate: 1 },
};

function world(): RobotWorld {
  const depot = makeFacility('warehouse', -5, -5, 0);
  depot.output = { kiln: 2, smart_pipe: 2, steel: 2, steel_plate: 1, rail_station: 1 };
  return { facilities: [depot], links: [], railway: createRailway(), damage: {} };
}

function blueprint() {
  const scene = world();
  const machine = makeFacility('kiln', 10, -7, 2);
  machine.output = { charcoal: 9 };
  scene.facilities.push(machine);
  scene.links.push({ ...makeLink('smart_pipe', 10, -7, 1), filter: 'charcoal', stock: { charcoal: 3 } });
  placeRailTile(scene.railway, 13, -7, 'private-block', ['south', 'east']);
  addRailStation(scene.railway, { id: 'private-station', x: 13, y: -7 });
  scene.railway.stations['private-station'].input.charcoal = 4;
  return captureBlueprint(scene, { x: 10, y: -7, width: 5, height: 4 });
}

describe('blueprint format', () => {
  it('round trips relative facilities, network filters and rail without runtime stock or original identifiers', () => {
    const design = blueprint();
    const encoded = encodeBlueprint(design);
    expect(decodeBlueprint(encoded)).toEqual(design);
    expect(design.facilities[0]).toEqual({ x: 0, y: 0, kind: 'kiln', recipeId: 'charcoal', rotation: 2 });
    expect(design.links[0]).toMatchObject({ x: 0, y: 0, filter: 'charcoal' });
    expect(design.rail[0]).toMatchObject({ x: 3, y: 0, block: 0, station: true, exits: ['east', 'south'] });
    expect(encoded).not.toMatch(/private-|stock|output|input|owner/);
    expect(decodeBlueprint(encoded.replace('"version":1', '"version":2'))).toBeUndefined();
    expect(decodeBlueprint(encoded.replace('"rotation":2', '"rotation":4'))).toBeUndefined();
    expect(decodeBlueprint(encoded.replace('"east"', '"diagonal"'))).toBeUndefined();
  });
});

describe('authorized construction robot work', () => {
  it('reserves scarce actual depot stock before atomically placing the complete layout', () => {
    const scene = world();
    const queue = createRobotQueue();
    const design = blueprint();
    const id = enqueueRobotJob(queue, { teamId: 'orange', depotId: '-5,-5', action: { kind: 'build', blueprint: design, x: 4, y: 3 } });
    const later = enqueueRobotJob(queue, { teamId: 'orange', depotId: '-5,-5', action: { kind: 'build', blueprint: design, x: 14, y: 3 } });
    stepRobotJobs(queue, scene, rules);
    expect(queue.jobs[id]).toMatchObject({ status: 'reserved', reserved: { kiln: 1, rail_station: 1, smart_pipe: 1, steel: 1 } });
    expect(queue.jobs[later]).toMatchObject({ status: 'blocked', reason: 'missingMaterials', missing: { rail_station: 1 } });
    expect(scene.facilities).toHaveLength(1);
    const restored: typeof queue = JSON.parse(JSON.stringify(queue));
    stepRobotJobs(restored, scene, rules);
    expect(restored.jobs[id].status).toBe('complete');
    expect(scene.facilities[1]).toMatchObject({ x: 4, y: 3, input: {}, output: {}, rotation: 2 });
    expect(scene.links[0]).toMatchObject({ x: 4, y: 3, stock: {}, filter: 'charcoal' });
    expect(scene.railway.stations['7,3']).toMatchObject({ x: 7, y: 3, input: {}, output: {} });
    expect(scene.facilities[0].output.rail_station).toBeUndefined();
  });

  it('holds the reservation when permissions or occupancy change and supports a full refund', () => {
    const scene = world();
    const queue = createRobotQueue();
    const id = enqueueRobotJob(queue, { teamId: 'orange', depotId: '-5,-5', action: { kind: 'build', blueprint: blueprint(), x: 4, y: 3 } });
    const original = structuredClone(scene.facilities[0].output);
    stepRobotJobs(queue, scene, rules);
    stepRobotJobs(queue, scene, { ...rules, authorize: (_team, operation) => operation !== 'build' });
    expect(queue.jobs[id]).toMatchObject({ status: 'blocked', reason: 'unauthorized' });
    scene.facilities.push(makeFacility('kiln', 4, 3, 0));
    stepRobotJobs(queue, scene, rules);
    expect(queue.jobs[id]).toMatchObject({ status: 'blocked', reason: 'overlap' });
    expect(scene.links).toEqual([]);
    expect(scene.railway.tiles).toEqual({});
    expect(cancelRobotJob(queue, scene, rules, 'orange', id)).toBe(true);
    expect(scene.facilities[0].output).toEqual(original);
  });

  it('uses actual repair materials only for damage and recovers removed facility stock', () => {
    const scene = world();
    const queue = createRobotQueue();
    const kiln = makeFacility('kiln', 2, 3, 0);
    kiln.input.wood = 8;
    scene.facilities.push(kiln);
    const action = { teamId: 'orange', depotId: '-5,-5', action: { kind: 'repair' as const, facilityId: kiln.id } };
    const repair = enqueueRobotJob(queue, action);
    stepRobotJobs(queue, scene, rules);
    expect(queue.jobs[repair]).toMatchObject({ status: 'blocked', reason: 'undamaged' });
    expect(scene.facilities[0].output.steel_plate).toBe(1);
    scene.damage[kiln.id] = 10;
    stepRobotJobs(queue, scene, rules);
    expect(scene.facilities[0].output.steel_plate).toBeUndefined();
    stepRobotJobs(queue, scene, rules);
    expect(scene.damage[kiln.id]).toBeUndefined();
    const remove = enqueueRobotJob(queue, { ...action, action: { ...action.action, kind: 'remove' } });
    stepRobotJobs(queue, scene, rules);
    expect(queue.jobs[remove].status).toBe('complete');
    expect(scene.facilities).toHaveLength(1);
    expect(scene.facilities[0].output).toMatchObject({ kiln: 3, wood: 8 });
  });
});
