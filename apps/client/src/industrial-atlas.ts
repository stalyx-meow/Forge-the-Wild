import url from '../../../assets/production/industrial-atlas.png?url';
import frameData from '../../../assets/production/industrial-atlas.json' with {type:'json'};

const frames:Readonly<Record<string,number[]>>=frameData;
let pending:Promise<HTMLImageElement>|undefined;

export function loadIndustrialAtlas() {
  return pending??=new Promise<HTMLImageElement>((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error('Industrial atlas unavailable'));
    image.src=url;
  });
}

export function drawFrame(context:CanvasRenderingContext2D,image:HTMLImageElement|undefined,key:string,x:number,y:number,w:number,h:number) {
  const source=Object.hasOwn(frames,key)?frames[key]:undefined;
  if(!source||!image) return false;
  context.imageSmoothingEnabled=false;
  context.drawImage(image,source[0],source[1],source[2],source[3],x,y,w,h);
  return true;
}
