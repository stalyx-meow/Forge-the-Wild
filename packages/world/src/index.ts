import { hash, noise, randomAt } from './noise.ts';

export const CHUNK_SIZE = 32;
export const TILE_PIXELS = 32;
export const WORLD_GENERATOR_VERSION = 3;
export const DEFAULT_WORLD_SEED = 285;
export const MIN_CHUNK = -0x4000000;
export const MAX_CHUNK = 0x3ffffff;
const MAX_SEED = 0xffffffff;
const ANCHOR_SPACING = 24;
const minerals = ['stone', 'iron_ore', 'coal', 'copper_ore'] as const;

export type ResourceKind = 'wood' | 'berries' | 'wheat_seed' | 'bauxite' | 'sand' | 'quartz' | 'limestone' | 'crude_oil' | 'uranium_ore' | (typeof minerals)[number];
export type Terrain = 'grassland' | 'forest' | 'desert' | 'tundra' | 'marsh' | 'hills' | 'river' | 'lake';
export interface Resource {
  readonly kind: ResourceKind;
  readonly amount: number;
  readonly deposit: string;
}
export interface Tile {
  readonly terrain: Terrain;
  readonly variation: number;
  readonly resource: Resource | null;
}
export interface Chunk {
  readonly cx: number;
  readonly cy: number;
  readonly version: number;
  readonly tiles: readonly Tile[];
}

function requireInteger(value: number, min: number, max: number, name: string) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`Invalid ${name}: ${value}`);
}

export function locateTile(x: number, y: number) {
  const min = MIN_CHUNK * CHUNK_SIZE, max = (MAX_CHUNK + 1) * CHUNK_SIZE - 1;
  requireInteger(x, min, max, 'tile x');
  requireInteger(y, min, max, 'tile y');
  const cx = Math.floor(x / CHUNK_SIZE), cy = Math.floor(y / CHUNK_SIZE);
  return {cx, cy, lx:x-cx*CHUNK_SIZE, ly:y-cy*CHUNK_SIZE};
}

function terrainAt(seed: number, x: number, y: number): Terrain {
  const elevation = noise(seed,x,y,70,1)*.72 + noise(seed,x,y,17,2)*.28;
  const moisture = noise(seed,x,y,62,3)*.74 + noise(seed,x,y,23,4)*.26;
  const heat = noise(seed,x,y,117,5);
  const riverBand = Math.floor((y+48)/144);
  let riverCenter = riverBand*144+24 + (noise(seed,x,riverBand*80,48,6)-.5)*39;
  if (riverBand===0 && Math.abs(x)<50) {
    const blend = Math.min(1,(50-Math.abs(x))/30);
    riverCenter += Math.max(0,22-riverCenter)*blend;
  }
  const riverWidth = 2.6 + noise(seed,x,riverBand*80,56,7)*2;
  const riverDistance = Math.abs(y-riverCenter);
  if (riverDistance < riverWidth) return 'river';
  if (elevation < .255 && moisture > .43) return 'lake';
  if ((moisture > .68 && elevation < .49) || (riverDistance < riverWidth+3 && elevation < .38)) return 'marsh';
  if (heat < .25) return 'tundra';
  if (elevation > .675) return 'hills';
  if (moisture < .31 && heat > .50) return 'desert';
  return moisture > .53 ? 'forest' : 'grassland';
}

function mineralAt(seed: number, x: number, y: number, version:number): Resource | null {
  const anchorX = Math.floor(x / ANCHOR_SPACING), anchorY = Math.floor(y / ANCHOR_SPACING);
  let deposit: Resource | null = null;
  let best = Infinity;
  for (let ay=anchorY-1;ay<=anchorY+1;ay++) {
    for (let ax=anchorX-1;ax<=anchorX+1;ax++) {
      if (randomAt(seed,ax,ay,10) < .41) continue;
      const centerX = ax*ANCHOR_SPACING + (hash(seed,ax,ay,11)%ANCHOR_SPACING);
      const centerY = ay*ANCHOR_SPACING + (hash(seed,ax,ay,12)%ANCHOR_SPACING);
      const radius = 4+hash(seed,ax,ay,13)%7;
      const dx=x-centerX, dy=y-centerY;
      if (Math.abs(dx) > 11 || Math.abs(dy) > 11) continue;
      const skew = randomAt(seed,ax,ay,14)-.5;
      const shape = ((dx+dy*skew)/radius)**2 + (dy/(radius*.68))**2;
      if (shape > .82+noise(seed,x,y,3,15)*.35 || shape >= best) continue;
      const available=version>=3?[...minerals,'bauxite','quartz','limestone','crude_oil','uranium_ore'] as const:minerals;
      const kind = available[hash(seed,ax,ay,16)%available.length];
      best = shape;
      deposit = {kind,amount:18+Math.floor(Math.max(0,1-shape)*65)+hash(seed,x,y,17)%21,deposit:`vein:${ax},${ay}`};
    }
  }
  return deposit;
}

const starterSites: readonly {kind:ResourceKind; x:number; y:number; radius:number}[] = [
  {kind:'wood',x:-8,y:-6,radius:3},
  {kind:'stone',x:-8,y:4,radius:2},
  {kind:'iron_ore',x:-3,y:9,radius:2},
  {kind:'coal',x:3,y:8,radius:2},
  {kind:'copper_ore',x:2,y:-8,radius:2},
];

function tree(seed: number,x: number,y: number): Resource {
  return {kind:'wood',amount:8+hash(seed,x,y,18)%13,deposit:`tree:${x},${y}`};
}

function starterTile(seed: number,x: number,y: number,variation:number): Tile {
  if ((x-9)**2 + (y-1)**2 <= 15) return {terrain:'lake',variation,resource:null};
  for (const site of starterSites) {
    if ((x-site.x)**2 + (y-site.y)**2 > site.radius**2) continue;
    if (site.kind === 'wood') {
      return {terrain:'forest',variation,resource:variation<5 || (x===site.x && y===site.y) ? tree(seed,x,y) : null};
    }
    return {terrain:'grassland',variation,resource:{kind:site.kind,amount:24+hash(seed,x,y,20)%32,deposit:`starter:${site.kind}`}};
  }
  return {terrain:'grassland',variation,resource:null};
}

export function createWorld(seed: number, version = WORLD_GENERATOR_VERSION) {
  requireInteger(seed,0,MAX_SEED,'world seed');
  if (version!==1 && version!==2 && version!==WORLD_GENERATOR_VERSION) throw new RangeError(`Unsupported world generator: ${version}`);

  function sample(x:number,y:number): Tile {
    const variation = hash(seed,x,y,21)%8;
    if (x*x+y*y <= 182+variation*2) {
      const tile=starterTile(seed,x,y,variation);
      if(version>=2 && !tile.resource && tile.terrain==='grassland' && (x-3)**2+(y+4)**2<=2) {
        return {...tile,resource:{kind:'berries',amount:8+variation,deposit:`berries:${x},${y}`}};
      }
      if(version>=3 && !tile.resource && tile.terrain==='grassland' && (x+4)**2+(y-3)**2<=2) {
        return {...tile,resource:{kind:'wheat_seed',amount:5+variation,deposit:`wheat:${x},${y}`}};
      }
      return tile;
    }
    const terrain = terrainAt(seed,x,y);
    if (terrain === 'river' || terrain === 'lake') return {terrain,variation,resource:null};
    const sand=version>=3&&terrain==='desert'&&variation>4?{kind:'sand' as const,amount:25+variation,deposit:`sand:${x},${y}`}:null;
    const mineral = mineralAt(seed,x,y,version);
    const treeDensity = terrain === 'forest' ? .31 : terrain === 'grassland' ? .018 : 0;
    const wild=version>=2 && terrain==='forest' && randomAt(seed,x,y,23)<.024
      ? {kind:'berries' as const,amount:8+variation,deposit:`berries:${x},${y}`} : null;
    const resource = mineral ?? sand ?? wild ?? (randomAt(seed,x,y,22) < treeDensity ? tree(seed,x,y) : null);
    return {terrain,variation,resource};
  }

  return {
    seed,version,spawn:{x:0,y:0} as const,
    tile(x:number,y:number): Tile {
      locateTile(x,y);
      return sample(x,y);
    },
    chunk(cx:number,cy:number): Chunk {
      requireInteger(cx,MIN_CHUNK,MAX_CHUNK,'chunk x');
      requireInteger(cy,MIN_CHUNK,MAX_CHUNK,'chunk y');
      const tiles = Array.from({length:CHUNK_SIZE**2},(_,index) =>
        sample(cx*CHUNK_SIZE+index%CHUNK_SIZE,cy*CHUNK_SIZE+Math.floor(index/CHUNK_SIZE)));
      return {cx,cy,version,tiles};
    },
  };
}
