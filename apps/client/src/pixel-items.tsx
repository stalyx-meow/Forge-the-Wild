import { useEffect, useRef } from 'react';
import { drawFrame, loadIndustrialAtlas } from './industrial-atlas.js';

const colors: Record<string, [string,string,string]> = {
  wood:['#765338','#a7794f','#d3ac74'],plank:['#8e6546','#bd905e','#e1bf8b'],
  stone:['#656a66','#939489','#c2bfb0'],iron_ore:['#565d59','#7f8980','#afac95'],
  coal:['#3f463e','#555e51','#7a8171'],iron_ingot:['#626a6b','#8b9793','#c1ccbd'],
  copper_ore:['#845a46','#b77a54','#d4a875'],charcoal:['#45453c','#676254','#918878'],
  gear:['#74664b','#a38959','#cdb889'],wire:['#835239','#b77d52','#dfa773'],
};

export function ItemArt({id}:{id:string}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let current=true;
    void loadIndustrialAtlas().then(atlas=>{
      if(!current) return;
      ctx.clearRect(0,0,24,24);
      drawFrame(ctx,atlas,'item:'+id,0,0,24,24);
    }).catch(()=>undefined);
    const [dark,mid,light] = colors[id] ?? colors.stone;
    const box = (x:number,y:number,w:number,h:number,fill:string) => {
      ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);
    };
    ctx.clearRect(0,0,24,24);
    box(3,18,18,2,'#d7d4c6');
    if (id==='wood' || id==='plank') {
      for (const [x,y] of [[4,11],[7,7]]) {
        box(x,y,13,7,dark);box(x,y,11,2,light);box(x,y+2,11,3,mid);box(x+9,y+3,4,3,light);box(x+11,y+4,1,1,dark);
      }
    } else if (id.includes('ingot') || id.includes('plate') || id==='steel') {
      for(const [x,y] of [[4,12],[7,7]]) {
        box(x,y+2,13,5,dark);box(x+2,y,10,5,light);box(x+2,y+4,10,2,mid);
      }
    } else if (id.includes('ore') || ['coal','stone','charcoal'].includes(id)) {
      for(const [x,y] of [[4,11],[12,10],[8,6]]) {
        box(x,y+2,8,7,dark);box(x+1,y+1,6,6,mid);box(x+2,y,4,2,light);box(x+5,y+4,2,2,light);
      }
    } else {
      box(5,8,14,10,dark);box(6,7,12,8,mid);box(7,6,10,3,light);box(8,10,8,2,dark);
      box(8,15,2,4,light);box(14,15,2,4,light);
    }
    return ()=>{current=false;};
  },[id]);
  return <canvas className="item-art" ref={ref} width={24} height={24} aria-hidden="true"/>;
}
