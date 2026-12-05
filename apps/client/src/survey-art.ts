import { CHUNK_SIZE, TILE_PIXELS } from '@ie/world';
import { facilitySize, linkKinds, railSignal } from '@ie/simulation';
import type { DefenseState, Facility, GroundDrop, Link, Railway } from '@ie/simulation';
import { drawFrame } from './industrial-atlas.js';
import type { Chunk, ResourceKind, Terrain, Tile } from '@ie/world';

export const SURVEY_TILES = CHUNK_SIZE * 2;
export const SURVEY_SIZE = SURVEY_TILES * TILE_PIXELS;
export const terrainLabels: Readonly<Record<Terrain, string>> = {
  grassland:'草原',forest:'森林',desert:'沙地',tundra:'寒带',marsh:'沼泽',hills:'丘陵',river:'河流',lake:'湖泊',
};
export const terrainColors: Readonly<Record<Terrain, readonly [string,string,string]>> = {
  grassland:['#899c66','#a3b17e','#758652'], forest:['#758a57','#92a76b','#607549'],
  desert:['#bda77a','#d1bd8e','#a89267'], tundra:['#b0bcb1','#cbd4c5','#899c93'],
  marsh:['#819472','#a8aa80','#697f6b'], hills:['#9b9980','#b8b298','#767a66'],
  river:['#5b887e','#79a091','#4d746d'], lake:['#5d8d84','#7aa193','#4d786f'],
};
export const resourceColors: Readonly<Record<ResourceKind, readonly [string,string,string]>> = {
  berries:['#466342','#72985c','#ae5d4d'], wheat_seed:['#78804a','#aba46d','#d8bd70'],
  bauxite:['#6b4d3d','#8e614b','#bea084'], sand:['#9e8d66','#bcac83','#d2bf94'],
  quartz:['#807e7c','#aaa5a4','#e1ddd0'], limestone:['#777267','#aba799','#d1cabb'],
  crude_oil:['#363a31','#50554a','#72786c'], uranium_ore:['#5f6a47','#8c9664','#b5b98f'],
  wood:['#465e40','#708b53','#9daf71'], stone:['#65695e','#92978b','#bdc0ad'],
  iron_ore:['#5c6059','#8b8e80','#b4ada0'], coal:['#333932','#535b4b','#777e6a'],
  copper_ore:['#704c3d','#a97455','#d1a17a'],
};

const isWater = (tile: Tile) => tile.terrain === 'river' || tile.terrain === 'lake';

export function paintSurvey(canvas: HTMLCanvasElement, chunks: readonly Chunk[], grid: boolean, facilities:readonly Facility[] = [], links:readonly Link[] = [], railway?:Railway, defense?:DefenseState, atlas?:HTMLImageElement, background?:HTMLCanvasElement, drops:readonly GroundDrop[] = []) {
  const context = canvas.getContext('2d')!;
  context.clearRect(0,0,SURVEY_SIZE,SURVEY_SIZE);
  if(background) context.drawImage(background,0,0);
  const tiles: Tile[] = [];
  const {cx,cy} = chunks[0];
  for (const chunk of background?[]:chunks) {
    for (const [index,tile] of chunk.tiles.entries()) {
      const x=(chunk.cx-cx)*CHUNK_SIZE+index%CHUNK_SIZE;
      const y=(chunk.cy-cy)*CHUNK_SIZE+Math.floor(index/CHUNK_SIZE);
      tiles[y*SURVEY_TILES+x]=tile;
    }
  }
  const rect = (x:number,y:number,width:number,height:number,color:string) => {
    context.fillStyle = color;
    context.fillRect(x,y,width,height);
  };
  const directions = [[0,-1,0,0,32,3],[1,0,29,0,3,32],[0,1,0,29,32,3],[-1,0,0,0,3,32]];
  for (const [index,tile] of tiles.entries()) {
    const col=index%SURVEY_TILES, row=Math.floor(index/SURVEY_TILES);
    const x=col*TILE_PIXELS, y=row*TILE_PIXELS;
    const [base,light,dark] = terrainColors[tile.terrain];
    const globalX=cx*CHUNK_SIZE+col, globalY=cy*CHUNK_SIZE+row;
    let state = Math.imul(globalX, 633910099) ^ Math.imul(globalY, 1431374977) ^ tile.variation;
    const small = (max:number) => {
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      return state%max;
    };
    const textured=drawFrame(context,atlas,`terrain:${tile.terrain}:${tile.variation}`,x,y,TILE_PIXELS,TILE_PIXELS);
    if(!textured) rect(x,y,TILE_PIXELS,TILE_PIXELS,base);
    for (let i=0;i<13;i++) {
      const markX=x+small(27),markY=y+small(31);
      const width=2+small(4);
      if(!textured) rect(markX,markY,width,isWater(tile)?1:2,i%3===0?dark:light);
    }
    for (const [dx,dy,rx,ry,w,h] of directions) {
      const nx=col+dx, ny=row+dy;
      if (nx<0 || nx>=SURVEY_TILES || ny<0 || ny>=SURVEY_TILES) continue;
      const neighbor=tiles[ny*SURVEY_TILES+nx];
      if (isWater(tile) && !isWater(neighbor)) rect(x+rx,y+ry,w,h,'#93a585');
    }
    if (!tile.resource) continue;
    const [shadow,mid,highlight] = resourceColors[tile.resource.kind];
    if (tile.resource.kind==='wood') {
      const tx=x+5+tile.variation,ty=y+5;
      rect(tx+3,ty+21,23,5,'#667950');
      rect(tx+9,ty+17,4,9,'#5e5440');
      for (let layer=3;layer>=0;layer--) {
        const width=7+layer*4;
        const offset=Math.floor((23-width)/2);
        rect(tx+offset,ty+layer*5,width,7,layer===3?shadow:mid);
        rect(tx+offset+1,ty+layer*5,width-3,2,highlight);
      }
    } else {
      for (let rock=0;rock<5;rock++) {
        const rx=x+3+small(21),ry=y+4+small(20),width=4+small(4);
        rect(rx,ry+3,width,4,shadow);
        rect(rx+1,ry+1,width-1,4,mid);
        rect(rx+2,ry,width-3,2,highlight);
      }
    }
  }
  const within=(x:number,y:number,w=1,h=1)=>x+w>cx*CHUNK_SIZE && x<(cx+2)*CHUNK_SIZE && y+h>cy*CHUNK_SIZE && y<(cy+2)*CHUNK_SIZE;
  const pipeColors={item:'#d1cfb7',smart:'#e6b974',power:'#f2cc60',liquid:'#75afc9',gas:'#a996c9',heat:'#d18560'};
  for(const link of links) {
    if(!within(link.x,link.y)) continue;
    const step=TILE_PIXELS;
    const layer=linkKinds[link.item];
    const offset=Object.keys(pipeColors).indexOf(layer)*2;
    const x=(link.x-cx*CHUNK_SIZE)*step+step/2-5+offset;
    const y=(link.y-cy*CHUNK_SIZE)*step+step/2-5+offset;
    const [dx,dy]=directions[link.rotation];
    rect(x-3,y-3,7,7,'#48534c');
    rect(Math.min(x,x+dx*16)-1,Math.min(y,y+dy*16)-1,Math.abs(dx)*16+3,Math.abs(dy)*16+3,pipeColors[layer]);
    rect(x-1,y-1,3,3,pipeColors[layer]);
  }
  if(railway) {
    for(const tile of Object.values(railway.tiles)) {
      if(!within(tile.x,tile.y)) continue;
      const x=(tile.x-cx*CHUNK_SIZE)*TILE_PIXELS, y=(tile.y-cy*CHUNK_SIZE)*TILE_PIXELS;
      rect(x+9,y+9,14,14,'#75664e');
      for(const [dx,dy] of directions) {
        if(!railway.tiles[`${tile.x+dx},${tile.y+dy}`]) continue;
        rect(Math.min(x+16,x+16+dx*16)-5,Math.min(y+16,y+16+dy*16)-5,Math.abs(dx)*16+10,Math.abs(dy)*16+10,'#75664e');
        rect(Math.min(x+16,x+16+dx*16)-2,Math.min(y+16,y+16+dy*16)-2,Math.abs(dx)*16+4,Math.abs(dy)*16+4,'#c3bfa2');
      }
      const signal=railSignal(railway,tile.x,tile.y);
      rect(x+20,y+8,4,4,signal==='clear'?'#96a36d':signal==='reserved'?'#d9ae5d':'#9b5041');
    }
    for(const train of Object.values(railway.trains)) {
      const position=railway.tiles[train.tile];
      const x=(position.x-cx*CHUNK_SIZE)*TILE_PIXELS,y=(position.y-cy*CHUNK_SIZE)*TILE_PIXELS;
      rect(x+4,y+9,26,17,'#394943');rect(x+5,y+7,21,12,'#9e714c');
      rect(x+7,y+8,8,5,'#d3af75');rect(x+20,y+9,5,6,'#53706e');rect(x+5,y+24,7,4,'#2d3733');rect(x+21,y+24,7,4,'#2d3733');
    }
  }
  if(defense) for(const scout of Object.values(defense.creatures)) {
    const x=(scout.x-cx*CHUNK_SIZE)*TILE_PIXELS,y=(scout.y-cy*CHUNK_SIZE)*TILE_PIXELS;
    const outline='#392e29';
    rect(x+7,y+22,18,4,'#352f2859');
    rect(x+10,y+25,12,2,'#352f2833');

    // Jointed legs sit behind the shell, with the foreclaws extending toward the ground.
    rect(x+7,y+12,18,3,outline);
    rect(x+5,y+14,4,3,outline);
    rect(x+23,y+14,4,3,outline);
    rect(x+7,y+18,18,4,outline);
    rect(x+5,y+21,5,4,outline);
    rect(x+22,y+21,5,4,outline);
    rect(x+6,y+21,3,2,'#a8865b');
    rect(x+23,y+22,3,2,'#826449');

    rect(x+11,y+6,10,2,outline);
    rect(x+9,y+8,14,9,outline);
    rect(x+12,y+7,7,2,'#b99b6d');
    rect(x+10,y+9,12,6,'#92704d');
    rect(x+10,y+9,9,2,'#c1a577');
    rect(x+12,y+12,9,1,'#b29768');
    rect(x+20,y+10,2,5,'#71543b');

    rect(x+11,y+16,10,7,outline);
    rect(x+13,y+16,6,3,'#765740');
    rect(x+12,y+19,2,2,'#f1bc69');
    rect(x+18,y+19,2,2,'#df9f54');
    rect(x+14,y+22,4,2,'#71543b');
  }
  for(const facility of facilities) {
    const {width,height}=facilitySize(facility.kind,facility.rotation);
    if(!within(facility.x,facility.y,width,height)) continue;
    const x=(facility.x-cx*CHUNK_SIZE)*TILE_PIXELS, y=(facility.y-cy*CHUNK_SIZE)*TILE_PIXELS;
    const w=width*TILE_PIXELS,h=height*TILE_PIXELS;
    if(drawFrame(context,atlas,'machine:'+facility.kind,x,y,w,h)) {
      if(facility.job&&facility.enabled) {
        rect(x+w*.43,y+h*.59,Math.max(2,w*.12),Math.max(2,h*.04),'#df9257');
        rect(x+w*.45,y+h*.59,Math.max(1,w*.04),Math.max(1,h*.02),'#f1c890');
      }
      const port=[[x+w/2,y+3],[x+w-4,y+h/2],[x+w/2,y+h-6],[x+3,y+h/2]][facility.rotation];
      rect(port[0]-2,port[1]-2,5,5,'#d1aa65');
      continue;
    }
    rect(x+3,y+5,w-2,h-2,'#526047');
    rect(x+2,y+3,w-4,h-7,'#6c6455');
    rect(x+3,y+3,w-6,4,'#a49c7e');
    if(facility.kind==='workbench') {
      rect(x+6,y+7,w-12,h-19,'#a38455');
      rect(x+9,y+8,9,3,'#d1b380');
      rect(x+6,y+h-12,4,6,'#473f32');
      rect(x+w-10,y+h-12,4,6,'#473f32');
    } else {
      rect(x+8,y+10,w-16,h-20,facility.kind==='kiln'?'#978167':'#777e6a');
      rect(x+9,y+10,w-18,4,facility.kind==='kiln'?'#b49d7e':'#abad95');
      rect(x+w*.36,y+h*.49,w*.28,h*.24,'#403b32');
      rect(x+w*.4,y+h*.54,w*.2,h*.12,facility.job?'#cc713d':'#675544');
      rect(x+w*.68,y+6,9,19,'#50584c');
      rect(x+w*.65,y+4,12,5,'#969b81');
    }
    const ports=[[x+w/2,y+3],[x+w-4,y+h/2],[x+w/2,y+h-6],[x+3,y+h/2]];
    const [px,py]=ports[facility.rotation];
    rect(px-2,py-2,5,5,'#d1aa65');
  }
  if (grid) {
    const line = CHUNK_SIZE*TILE_PIXELS;
    context.setLineDash([12,8]);
    context.lineWidth=3;
    context.strokeStyle='#f4ecc9bb';
    context.beginPath();
    context.moveTo(line,0);context.lineTo(line,SURVEY_SIZE);
    context.moveTo(0,line);context.lineTo(SURVEY_SIZE,line);
    context.stroke();
    context.setLineDash([]);
  }
  const spawnX=-cx*CHUNK_SIZE*TILE_PIXELS+TILE_PIXELS/2;
  const spawnY=-cy*CHUNK_SIZE*TILE_PIXELS+TILE_PIXELS/2;
  if (spawnX>=0 && spawnX<SURVEY_SIZE && spawnY>=0 && spawnY<SURVEY_SIZE) {
    rect(spawnX-12,spawnY-12,24,24,'#564733');
    rect(spawnX-9,spawnY-9,18,18,'#f3cf87');
    rect(spawnX-5,spawnY-5,10,10,'#a3632e');
  }
  for(const pile of drops) {
    if(!within(pile.x,pile.y)) continue;
    const x=(pile.x-cx*CHUNK_SIZE)*TILE_PIXELS,y=(pile.y-cy*CHUNK_SIZE)*TILE_PIXELS;
    rect(x+4,y+16,24,12,'#423e2e');
    rect(x+5,y+15,22,11,'#c49854');
    Object.keys(pile.stock).slice(0,3).forEach((item,index)=>{
      const dx=x+5+index*5,dy=y+10+(index%2)*3;
      if(!drawFrame(context,atlas,'item:'+item,dx,dy,13,13)) {
        rect(dx+2,dy+3,9,8,'#f2d294');
        rect(dx+3,dy+9,7,2,'#8d673f');
      }
    });
  }
}
