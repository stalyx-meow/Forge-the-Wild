import { MAX_BLUEPRINT_CHARS } from '@ie/protocol';
import { items, machines, recipes } from '@ie/content';
import { addStock, amountIn, BUFFER_LIMIT, containsTile, facilitySize, isStock, makeFacility } from './facilities.ts';
import type { Facility, Stock } from './facilities.ts';
import { isLinkItem, makeLink, matchingLayer, linkKinds } from './networks.ts';
import type { Link } from './networks.ts';
import { addRailStation, placeRailTile } from './railway.ts';
import type { RailDirection, Railway } from './railway.ts';

interface Point { x: number; y: number }
interface Selection extends Point { width: number; height: number }
type FacilityDesign = Pick<Facility, 'kind' | 'rotation' | 'recipeId' | 'x' | 'y'>;
type LinkDesign = Pick<Link, 'item' | 'rotation' | 'filter' | 'x' | 'y'>;
interface RailDesign extends Point { block: number; exits: RailDirection[]; station: boolean }
export interface Blueprint {
  version: 1;
  width: number;
  height: number;
  facilities: FacilityDesign[];
  links: LinkDesign[];
  rail: RailDesign[];
}
export interface RobotWorld {
  facilities: Facility[];
  links: Link[];
  railway: Railway;
  /** Remaining damage per facility. Set through an authoritative damage operation. */
  damage: Record<string, number>;
}
export interface RobotRules {
  authorize(teamId: string, operation: 'depot' | 'build' | 'remove' | 'repair', x: number, y: number): boolean;
  buildable(x: number, y: number, kind: 'facility' | 'link' | 'rail'): boolean;
  railCost?: Readonly<Stock>;
  repairCost?: Readonly<Stock>;
}
export type RobotAction = { kind: 'build'; blueprint: Blueprint; x: number; y: number } |
  { kind: 'remove' | 'repair'; facilityId: string };
interface JobRequest { teamId: string; depotId: string; action: RobotAction }
type BlockReason = 'missingDepot' | 'unauthorized' | 'overlap' | 'invalidTerrain' | 'missingMaterials' |
  'missingTarget' | 'depotFull' | 'undamaged';
export interface RobotJob extends JobRequest {
  id: string;
  status: 'queued' | 'reserved' | 'blocked' | 'complete' | 'cancelled';
  reserved: Stock;
  reason?: BlockReason;
  missing?: Stock;
}
export interface RobotQueue { nextId: number; jobs: Record<string, RobotJob> }

const MAX_SIDE = 128;
const DIRECTIONS: readonly RailDirection[] = ['north', 'east', 'south', 'west'];
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const coordinate = (value: unknown): value is number => int(value, -0x80000000, 0x7fffffff);
const validString = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const tileId = ({ x, y }: Point) => `${x},${y}`;
const pointOrder = (left: Point, right: Point) => left.y - right.y || left.x - right.x;
const lexical = (left: string, right: string) => left < right ? -1 : Number(left > right);
const railCost = { rail_track: 1 };
const repairCost = { repair_kit: 1 };

function footprint(shape: { x: number; y: number; kind: string; rotation: number }): Point[] {
  const { width, height } = facilitySize(shape.kind, shape.rotation);
  return Array.from({ length: height }, (_, dy) =>
    Array.from({ length: width }, (_, dx) => ({ x: shape.x + dx, y: shape.y + dy }))).flat();
}

function readBlueprint(value: unknown): Blueprint | undefined {
  if (!isRecord(value) || value.version !== 1 || !int(value.width, 1, MAX_SIDE) || !int(value.height, 1, MAX_SIDE) ||
      !Array.isArray(value.facilities) || !Array.isArray(value.links) || !Array.isArray(value.rail)) return;
  const { width, height } = value;
  const area = width * height;
  if (value.facilities.length > area || value.links.length > area * Object.keys(linkKinds).length || value.rail.length > area) return;
  const layout: Blueprint = { version: 1, width, height, facilities: [], links: [], rail: [] };
  const inside = (entry: Record<string, unknown>): entry is { x: number; y: number } & Record<string, unknown> =>
    int(entry.x, 0, width - 1) && int(entry.y, 0, height - 1);
  const footprintCells = new Set<string>();
  const links = new Set<string>();
  const rails = new Set<string>();
  for (const entry of value.facilities) {
    if (!isRecord(entry) || !inside(entry) || typeof entry.kind !== 'string' || !int(entry.rotation, 0, 3)) return;
    const machine = machines.get(entry.kind);
    if (!machine || (entry.recipeId !== null &&
      (typeof entry.recipeId !== 'string' || !machine.recipes.includes(entry.recipeId)))) return;
    const design: FacilityDesign = { x: entry.x, y: entry.y, kind: entry.kind, recipeId: entry.recipeId, rotation: entry.rotation };
    for (const tile of footprint(design)) {
      const id = tileId(tile);
      if (tile.x >= width || tile.y >= height || footprintCells.has(id)) return;
      footprintCells.add(id);
    }
    layout.facilities.push(design);
  }
  for (const entry of value.links) {
    if (!isRecord(entry) || !inside(entry) || typeof entry.item !== 'string' || !isLinkItem(entry.item) || !int(entry.rotation, 0, 3)) return;
    if (entry.filter !== undefined && (typeof entry.filter !== 'string' || !items.has(entry.filter) ||
        !matchingLayer(linkKinds[entry.item], entry.filter))) return;
    const layer=entry.item==='smart_pipe'?'item':linkKinds[entry.item];
    const key = `${layer}:${tileId(entry)}`;
    if (links.has(key)) return;
    links.add(key);
    layout.links.push({ x: entry.x, y: entry.y, item: entry.item, rotation: entry.rotation,
      ...(entry.filter === undefined ? {} : { filter: entry.filter }) });
  }
  for (const entry of value.rail) {
    if (!isRecord(entry) || !inside(entry) || !int(entry.block, 0, area - 1) || typeof entry.station !== 'boolean' ||
      !Array.isArray(entry.exits) || !entry.exits.length || entry.exits.length > DIRECTIONS.length ||
      entry.exits.some(exit => !DIRECTIONS.includes(exit)) || new Set(entry.exits).size !== entry.exits.length) return;
    const id = tileId(entry);
    if (rails.has(id) || footprintCells.has(id)) return;
    rails.add(id);
    layout.rail.push({ x: entry.x, y: entry.y, block: entry.block, station: entry.station,
      exits: DIRECTIONS.filter(exit => (entry.exits as RailDirection[]).includes(exit)) });
  }
  layout.facilities.sort(pointOrder);
  layout.links.sort((left, right) => pointOrder(left, right) || lexical(left.item, right.item));
  layout.rail.sort(pointOrder);
  return layout;
}

/** Capture a rectangle in world coordinates. Facilities partially in the rectangle are omitted. */
export function captureBlueprint(world: Pick<RobotWorld, 'facilities' | 'links' | 'railway'>, selection: Selection): Blueprint {
  const { x, y, width, height } = selection;
  if (!coordinate(x) || !coordinate(y) || !int(width, 1, MAX_SIDE) || !int(height, 1, MAX_SIDE) ||
      !coordinate(x + width - 1) || !coordinate(y + height - 1)) throw new RangeError('Invalid blueprint selection');
  const within = (tile: Point) => tile.x >= x && tile.x < x + width && tile.y >= y && tile.y < y + height;
  const relative = (tile: Point) => ({ x: tile.x - x, y: tile.y - y });
  const facilities = world.facilities.filter(facility => footprint(facility).every(within))
    .map(facility => ({ ...relative(facility), kind: facility.kind, recipeId: facility.recipeId, rotation: facility.rotation }));
  const links = world.links.filter(within)
    .map(link => ({ ...relative(link), item: link.item, rotation: link.rotation, filter: link.filter }));
  const blocks = new Map<string, number>();
  const stations = new Set(Object.values(world.railway.stations).map(tileId));
  const rail = Object.values(world.railway.tiles).filter(within).sort(pointOrder).map(tile => {
    if (!blocks.has(tile.blockId)) blocks.set(tile.blockId, blocks.size);
    return { ...relative(tile), block: blocks.get(tile.blockId)!, exits: tile.exits, station: stations.has(tileId(tile)) };
  });
  const blueprint = readBlueprint({ version: 1, width, height, facilities, links, rail });
  if (!blueprint) throw new RangeError('Invalid blueprint layout');
  return blueprint;
}

export function encodeBlueprint(blueprint: Blueprint): string {
  const validated = readBlueprint(blueprint);
  if (!validated) throw new RangeError('Invalid blueprint layout');
  return JSON.stringify(validated);
}

export function decodeBlueprint(serialized: string): Blueprint | undefined {
  if (typeof serialized !== 'string' || serialized.length > MAX_BLUEPRINT_CHARS) return;
  try {
    return readBlueprint(JSON.parse(serialized));
  } catch {
    return undefined;
  }
}

export function createRobotQueue(): RobotQueue {
  return { nextId: 1, jobs: {} };
}

function readAction(value: unknown): RobotAction | undefined {
  if (!isRecord(value)) return;
  if ((value.kind === 'remove' || value.kind === 'repair') && validString(value.facilityId)) {
    return { kind: value.kind, facilityId: value.facilityId };
  }
  if (value.kind === 'build' && coordinate(value.x) && coordinate(value.y)) {
    const blueprint = readBlueprint(value.blueprint);
    if (blueprint && (blueprint.facilities.length || blueprint.links.length || blueprint.rail.length) &&
        coordinate(value.x + blueprint.width - 1) && coordinate(value.y + blueprint.height - 1)) {
      return { kind: 'build', blueprint, x: value.x, y: value.y };
    }
  }
}

/** Enqueue only with a trusted team ID. Access, stock and footprint are checked when the robot acts. */
export function enqueueRobotJob(queue: RobotQueue, request: JobRequest): string {
  const action = readAction(request.action);
  if (!action || !validString(request.teamId) || !validString(request.depotId)) throw new RangeError('Invalid robot job');
  const id = `robot-${queue.nextId++}`;
  queue.jobs[id] = { id, teamId: request.teamId, depotId: request.depotId, action, reserved: {}, status: 'queued' };
  return id;
}

function getDepot(world: RobotWorld, job: RobotJob): Facility | undefined {
  return world.facilities.find(facility => facility.id === job.depotId && facility.kind === 'warehouse');
}
function withStock(stock: Stock, bundle: Readonly<Stock>, add: boolean) {
  for (const [item, quantity] of Object.entries(bundle)) addStock(stock, item, add ? quantity : -quantity);
}
function canFit(stock: Stock, bundle: Readonly<Stock>) {
  return Object.entries(bundle).every(([item, quantity]) => amountIn(stock, item) + quantity <= BUFFER_LIMIT);
}
function block(job: RobotJob, reason: BlockReason, missing?: Stock) {
  job.status = 'blocked';
  job.reason = reason;
  job.missing = missing;
}
function complete(job: RobotJob, status: 'complete' | 'cancelled') {
  job.status = status;
  job.reserved = {};
  delete job.reason;
  delete job.missing;
}

export function cancelRobotJob(queue: RobotQueue, world: RobotWorld, rules: RobotRules, teamId: string, id: string): boolean {
  const job = Object.hasOwn(queue.jobs, id) ? queue.jobs[id] : undefined;
  if (!job || job.teamId !== teamId || job.status === 'complete' || job.status === 'cancelled') return false;
  if (Object.keys(job.reserved).length) {
    const depot = getDepot(world, job);
    if (!depot || !rules.authorize(teamId, 'depot', depot.x, depot.y) || !canFit(depot.output, job.reserved)) return false;
    withStock(depot.output, job.reserved, true);
  }
  complete(job, 'cancelled');
  return true;
}

function reserve(job: RobotJob, depot: Facility, required: Readonly<Stock>): boolean {
  if (!Object.keys(required).length || Object.keys(job.reserved).length) return true;
  const missing: Stock = {};
  for (const [item, amount] of Object.entries(required)) {
    const shortfall = amount - amountIn(depot.output, item);
    if (shortfall > 0) missing[item] = shortfall;
  }
  if (Object.keys(missing).length) {
    block(job, 'missingMaterials', missing);
    return false;
  }
  withStock(depot.output, required, false);
  job.reserved = { ...required };
  job.status = 'reserved';
  delete job.reason;
  delete job.missing;
  return false;
}

function workBuild(world: RobotWorld, rules: RobotRules, job: RobotJob, depot: Facility, action: Extract<RobotAction, { kind: 'build' }>) {
  const { blueprint, x, y } = action;
  const absolute = <T extends Point>(tile: T): T => ({ ...tile, x: x + tile.x, y: y + tile.y });
  const facilities = blueprint.facilities.map(absolute);
  const links = blueprint.links.map(absolute);
  const rail = blueprint.rail.map(absolute);
  const authorizes = (point: Point) => rules.authorize(job.teamId, 'build', point.x, point.y);
  for (const facility of facilities) {
    for (const tile of footprint(facility)) {
      if (!authorizes(tile)) return block(job, 'unauthorized');
      if (!rules.buildable(tile.x, tile.y, 'facility')) return block(job, 'invalidTerrain');
      if (world.railway.tiles[tileId(tile)] || world.facilities.some(other => containsTile(other, tile.x, tile.y))) return block(job, 'overlap');
    }
  }
  for (const link of links) {
    if (!authorizes(link)) return block(job, 'unauthorized');
    if (!rules.buildable(link.x, link.y, 'link')) return block(job, 'invalidTerrain');
    if (world.links.some(other => other.x === link.x && other.y === link.y && (linkKinds[other.item] === linkKinds[link.item] ||
      [other.item,link.item].every(item=>item==='item_pipe'||item==='smart_pipe')))) return block(job, 'overlap');
  }
  for (const tile of rail) {
    if (!authorizes(tile)) return block(job, 'unauthorized');
    if (!rules.buildable(tile.x, tile.y, 'rail')) return block(job, 'invalidTerrain');
    if (world.railway.tiles[tileId(tile)] || world.facilities.some(other => containsTile(other, tile.x, tile.y))) return block(job, 'overlap');
  }
  const required: Stock = {};
  for (const facility of facilities) addStock(required, facility.kind, 1);
  for (const link of links) addStock(required, link.item, 1);
  for (const tile of rail) {
    withStock(required, rules.railCost ?? railCost, true);
    if (tile.station) addStock(required, 'rail_station', 1);
  }
  if (!reserve(job, depot, required)) return;
  if (rail.length) {
    const railway = structuredClone(world.railway);
    const prefix = `blueprint:${x},${y}:${railway.topologyVersion}`;
    for (const tile of rail) {
      if (!placeRailTile(railway, tile.x, tile.y, `${prefix}:${tile.block}`, tile.exits, job.teamId) ||
        (tile.station && !addRailStation(railway, { id: tileId(tile), x: tile.x, y: tile.y }))) return block(job, 'overlap');
    }
    Object.assign(world.railway, railway);
  }
  for (const facility of facilities) {
    world.facilities.push({ ...makeFacility(facility.kind, facility.x, facility.y, facility.rotation), recipeId: facility.recipeId, teamId: job.teamId });
  }
  for (const link of links) {
    world.links.push({ ...makeLink(link.item, link.x, link.y, link.rotation), teamId:job.teamId, ...(link.filter === undefined ? {} : { filter: link.filter }) });
  }
  complete(job, 'complete');
}

function workFacility(world: RobotWorld, rules: RobotRules, job: RobotJob, depot: Facility, action: Exclude<RobotAction, { kind: 'build' }>) {
  const target = world.facilities.find(facility => facility.id === action.facilityId);
  if (!target || target === depot) return block(job, 'missingTarget');
  if (!footprint(target).every(point => rules.authorize(job.teamId, action.kind, point.x, point.y))) return block(job, 'unauthorized');
  if (action.kind === 'repair') {
    if (!(world.damage[target.id] > 0)) return block(job, 'undamaged');
    if (!reserve(job, depot, rules.repairCost ?? repairCost)) return;
  } else {
    const recovered: Stock = { [target.kind]: 1 };
    const inputs = target.job ? recipes.get(target.job.recipeId)?.inputs ?? {} : {};
    for (const source of [target.input, target.output, inputs]) withStock(recovered, source, true);
    if (!canFit(depot.output, recovered)) return block(job, 'depotFull');
    withStock(depot.output, recovered, true);
    world.facilities.splice(world.facilities.indexOf(target), 1);
  }
  delete world.damage[target.id];
  complete(job, 'complete');
}

/** Called once per authoritative tick. A reserved batch commits on a subsequent tick. */
export function stepRobotJobs(queue: RobotQueue, world: RobotWorld, rules: RobotRules) {
  for (const job of Object.values(queue.jobs)) {
    if (job.status === 'complete' || job.status === 'cancelled') continue;
    const depot = getDepot(world, job);
    if (!depot) { block(job, 'missingDepot'); continue; }
    if (!rules.authorize(job.teamId, 'depot', depot.x, depot.y)) { block(job, 'unauthorized'); continue; }
    if (job.action.kind === 'build') workBuild(world, rules, job, depot, job.action);
    else workFacility(world, rules, job, depot, job.action);
  }
}

export function isRobotQueue(value: unknown): value is RobotQueue {
  if (!isRecord(value) || !int(value.nextId, 1, Number.MAX_SAFE_INTEGER) || !isRecord(value.jobs)) return false;
  const nextId = value.nextId;
  const statuses = ['queued', 'reserved', 'blocked', 'complete', 'cancelled'];
  const reasons = ['missingDepot', 'unauthorized', 'overlap', 'invalidTerrain', 'missingMaterials', 'missingTarget', 'depotFull', 'undamaged'];
  return Object.entries(value.jobs).every(([id, job]) => {
    const number = Number(id.slice(6));
    if (!int(number, 1, nextId - 1) || id !== `robot-${number}` || !isRecord(job) || job.id !== id || !validString(job.teamId) ||
        !validString(job.depotId) || !readAction(job.action) || !statuses.includes(job.status as string) ||
        !isStock(job.reserved, Number.MAX_SAFE_INTEGER)) return false;
    const reserved = Object.keys(job.reserved).length > 0;
    if (job.status === 'reserved' ? !reserved : job.status !== 'blocked' && reserved) return false;
    if (job.status === 'blocked' ? !reasons.includes(job.reason as string) : job.reason !== undefined) return false;
    return job.reason === 'missingMaterials' ? isStock(job.missing, Number.MAX_SAFE_INTEGER) : job.missing === undefined;
  });
}
