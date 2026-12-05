import { expect, test } from 'vitest';
import { CHUNK_SIZE, createWorld, locateTile, WORLD_GENERATOR_VERSION } from '../packages/world/src/index.js';
import type { ResourceKind } from '../packages/world/src/index.js';

test('signed integer coordinates split at the correct chunk edges', () => {
  expect(locateTile(-1,-33)).toEqual({cx:-1,cy:-2,lx:31,ly:31});
  expect(locateTile(-32,32)).toEqual({cx:-1,cy:1,lx:0,ly:0});
  expect(locateTile(31,-32)).toEqual({cx:0,cy:-1,lx:31,ly:0});
  expect(() => locateTile(0.5,0)).toThrow(RangeError);
});

test('versioned chunks are reproducible, independent of access order and sensitive to the seed', () => {
  const world = createWorld(125);
  const chunk = world.chunk(-3,4);
  const sameWorld = createWorld(125);
  sameWorld.chunk(7,3);
  expect(sameWorld.chunk(-3,4)).toEqual(chunk);
  expect(chunk).toMatchObject({cx:-3,cy:4,version:WORLD_GENERATOR_VERSION});
  expect(chunk.tiles).toHaveLength(CHUNK_SIZE ** 2);
  expect(createWorld(126).chunk(-3,4).tiles).not.toEqual(chunk.tiles);
  expect(() => createWorld(125,0)).toThrow(RangeError);
  expect(() => createWorld(1.5)).toThrow(RangeError);
  expect(() => world.chunk(Number.MAX_SAFE_INTEGER,0)).toThrow(RangeError);
});

test('chunk tiles agree with point samples across signed chunk boundaries', () => {
  const world = createWorld(285);
  for (const [cx,cy] of [[-2,-1],[-1,-1],[0,0],[1,0],[2,-3]]) {
    const chunk = world.chunk(cx,cy);
    for (const [lx,ly] of [[0,0],[0,31],[31,0],[31,31],[17,6]]) {
      expect(chunk.tiles[ly*CHUNK_SIZE+lx]).toEqual(world.tile(cx*CHUNK_SIZE+lx,cy*CHUNK_SIZE+ly));
    }
  }
});

test('a river and a single mineral deposit can continue across chunk seams', () => {
  const world = createWorld(285);
  let crossesRiver = false;
  let crossesDeposit = false;
  for (let seam=-3;seam<=3;seam++) {
    const x=seam*CHUNK_SIZE;
    for (let y=-96;y<=96;y++) {
      const a=world.tile(x-1,y), b=world.tile(x,y);
      crossesRiver ||= a.terrain==='river' && b.terrain==='river';
      crossesDeposit ||= !!a.resource && a.resource.kind!=='wood' && a.resource.deposit === b.resource?.deposit;
    }
  }
  expect(crossesRiver).toBe(true);
  expect(crossesDeposit).toBe(true);
});

test.each([0,1,285,7341,0xffffffff])('seed %i has reachable shoreline and starter resources', seed => {
  const world = createWorld(seed);
  const {x,y}=world.spawn;
  expect(world.tile(x,y)).toMatchObject({terrain:'grassland', resource:null});
  const visited = new Set<string>();
  const queue: [number,number][] = [[x,y]];
  const available = new Set<ResourceKind>();
  let water = false;
  for (let index=0;index<queue.length;index++) {
    const [tx,ty]=queue[index];
    const key=`${tx},${ty}`;
    if (visited.has(key) || Math.abs(tx-x)>16 || Math.abs(ty-y)>16) continue;
    visited.add(key);
    const tile=world.tile(tx,ty);
    if (tile.terrain==='river' || tile.terrain==='lake') {
      water=true;
      continue;
    }
    if (tile.resource) {
      expect(tile.resource.amount).toBeGreaterThan(0);
      expect(Number.isSafeInteger(tile.resource.amount)).toBe(true);
      available.add(tile.resource.kind);
      if (tile.resource.kind==='wood') continue;
    }
    queue.push([tx+1,ty],[tx-1,ty],[tx,ty+1],[tx,ty-1]);
  }
  expect(water).toBe(true);
  expect([...available]).toEqual(expect.arrayContaining(['wood','stone','iron_ore','coal','copper_ore']));
});

test.each([0,1,2,285,7341])('the river remains continuous past the starter area for seed %i', seed => {
  const world=createWorld(seed);
  const waterRows = (x:number) => Array.from({length:60},(_,y)=>y).filter(y=>world.tile(x,y).terrain==='river');
  let prior=waterRows(-48);
  for(let x=-47;x<=48;x++) {
    const current=waterRows(x);
    expect(current.some(y=>prior.includes(y))).toBe(true);
    prior=current;
  }
});
