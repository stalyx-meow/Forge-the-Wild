import { CHUNK_SIZE, MIN_CHUNK, MAX_CHUNK } from '@ie/world';
import type { createWorld } from '@ie/world';
import type { MovementIntent } from '@ie/protocol';

export type MovementWorld = Pick<ReturnType<typeof createWorld>, 'spawn' | 'tile' | 'seed' | 'version'>;
export type OccupiedTile = (x:number,y:number)=>boolean;

export const UNITS_PER_TILE = 1024;
const BODY_RADIUS = 256;
const WALK_SPEED = 176;
const SPRINT_SPEED = 272;
const DIAGONAL_FACTOR = 181;
const DIAGONAL_SCALE = 256;
const MIN_TILE = MIN_CHUNK*CHUNK_SIZE;
const MAX_TILE = (MAX_CHUNK+1)*CHUNK_SIZE-1;

export interface PlayerPosition {
  x:number;
  y:number;
  facingX:MovementIntent['x'];
  facingY:MovementIntent['y'];
  moving:boolean;
  blocked:boolean;
  sprinting:boolean;
}

export const tileIndex = (units:number) => Math.floor(units/UNITS_PER_TILE);

export function playerTile(position: Pick<PlayerPosition,'x'|'y'>) {
  return {x:tileIndex(position.x),y:tileIndex(position.y)};
}

export function createPlayer(world:MovementWorld): PlayerPosition {
  return {x:world.spawn.x*UNITS_PER_TILE+UNITS_PER_TILE/2,y:world.spawn.y*UNITS_PER_TILE+UNITS_PER_TILE/2,
    facingX:0,facingY:1,moving:false,blocked:false,sprinting:false};
}

export function canOccupy(world: MovementWorld,occupied: OccupiedTile,x:number,y:number):boolean {
  const left=tileIndex(x-BODY_RADIUS), right=tileIndex(x+BODY_RADIUS-1);
  const top=tileIndex(y-BODY_RADIUS), bottom=tileIndex(y+BODY_RADIUS-1);
  if (left<MIN_TILE || right>MAX_TILE || top<MIN_TILE || bottom>MAX_TILE) return false;
  for(let ty=top;ty<=bottom;ty++) {
    for(let tx=left;tx<=right;tx++) {
      const tile=world.tile(tx,ty);
      if (tile.terrain==='river' || tile.terrain==='lake' || tile.resource?.kind==='wood' || occupied(tx,ty)) return false;
    }
  }
  return true;
}

// Each tick moves less than one tile. On contact, keep the last legal sub-tile position.
function advanceAxis(start:number, delta:number, passable:(position:number)=>boolean) {
  if (delta===0 || passable(start+delta)) return start+delta;
  const direction=Math.sign(delta);
  let open=0, blocked=Math.abs(delta);
  while(blocked-open>1) {
    const middle=Math.floor((open+blocked)/2);
    if(passable(start+middle*direction)) open=middle;
    else blocked=middle;
  }
  return start+open*direction;
}

export function stepPlayer(player:PlayerPosition,intent:MovementIntent,world:MovementWorld,occupied:OccupiedTile):PlayerPosition {
  if (!intent.x && !intent.y) {
    return player.moving || player.blocked ? {...player,moving:false,blocked:false,sprinting:false} : player;
  }
  const speed=intent.sprint?SPRINT_SPEED:WALK_SPEED;
  const step=intent.x && intent.y ? Math.round(speed*DIAGONAL_FACTOR/DIAGONAL_SCALE) : speed;
  const dx=intent.x*step, dy=intent.y*step;
  const x=advanceAxis(player.x,dx,next=>canOccupy(world,occupied,next,player.y));
  const y=advanceAxis(player.y,dy,next=>canOccupy(world,occupied,x,next));
  const moving=x!==player.x || y!==player.y;
  return {x,y,facingX:intent.x,facingY:intent.y,moving,blocked:x!==player.x+dx || y!==player.y+dy,sprinting:moving&&intent.sprint};
}
