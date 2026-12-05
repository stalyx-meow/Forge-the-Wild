import { TICK_RATE } from '@ie/protocol';
import type { Tile } from '@ie/world';
import type { MovementWorld } from './movement.ts';

export interface ResourceChange { x:number; y:number; amount:number; regrowAt?:number }
const key=(x:number,y:number)=>`${x},${y}`;
const REGROW_TICKS=600*TICK_RATE;

export function applyResourceChange(tile:Tile,change:ResourceChange|undefined):Tile {
  if(!change || !tile.resource) return tile;
  return {...tile,resource:change.amount>0?{...tile.resource,amount:change.amount}:null};
}

export class ResourceField {
  private changes=new Map<string,ResourceChange>();
  private nextRegrowth=Infinity;
  revision=0;
  private readonly world:MovementWorld;
  constructor(world:MovementWorld) { this.world=world; }

  tile(x:number,y:number):Tile {
    return applyResourceChange(this.world.tile(x,y),this.changes.get(key(x,y)));
  }

  snapshot():ResourceChange[] {
    return [...this.changes.values()].sort((a,b)=>a.y-b.y||a.x-b.x).map(change=>({...change}));
  }

  record(x:number,y:number,amount:number,tick:number,renewable:boolean) {
    const regrowAt=renewable&&amount===0?tick+REGROW_TICKS:undefined;
    this.changes.set(key(x,y),regrowAt===undefined?{x,y,amount}:{x,y,amount,regrowAt});
    this.nextRegrowth=Math.min(this.nextRegrowth,regrowAt??Infinity);
    this.revision++;
  }

  grow(tick:number,occupied:(x:number,y:number)=>boolean) {
    if(tick<this.nextRegrowth) return;
    this.nextRegrowth=Infinity;
    for(const [id,change] of this.changes) {
      if(change.regrowAt===undefined) continue;
      if(change.regrowAt<=tick && !occupied(change.x,change.y)) {
        this.changes.delete(id);
        this.revision++;
        continue;
      }
      const next=change.regrowAt<=tick?tick+TICK_RATE:change.regrowAt;
      if(next!==change.regrowAt) {
        this.changes.set(id,{...change,regrowAt:next});
        this.revision++;
      }
      this.nextRegrowth=Math.min(this.nextRegrowth,next);
    }
  }

  restore(changes:readonly ResourceChange[]) {
    this.changes=new Map(changes.map(change=>[key(change.x,change.y),{...change}]));
    this.nextRegrowth=changes.reduce((earliest,change)=>Math.min(earliest,change.regrowAt??Infinity),Infinity);
    this.revision++;
  }
}
