import type { PlayerPosition } from '@ie/simulation';

export const EXPLORER_WIDTH=32;
export const EXPLORER_HEIGHT=48;
export const EXPLORER_FOOT=42;

// Temporary 32×48 pixel sprite with a helmet, field pack and directional walk pose.
export function paintExplorer(canvas:HTMLCanvasElement,player:PlayerPosition,frame:number) {
  const c=canvas.getContext('2d')!;
  c.clearRect(0,0,EXPLORER_WIDTH,EXPLORER_HEIGHT);
  const rect=(x:number,y:number,w:number,h:number,tone:string)=>{
    c.fillStyle=tone;
    c.fillRect(x,y,w,h);
  };
  const ink='#333d37', shadow='#536353', coat='#616f5b', light='#adab88';
  const side=player.facingX;
  const back=player.facingY<0;
  const stride=player.moving?[-1,0,1,0][frame%4]*3:0;
  rect(6,40,21,5,'#37463460');
  rect(9,45,16,2,'#37463435');
  rect(8,28,16,6,ink);
  rect(9+side,31+stride,6,9,shadow);
  rect(17+side,31-stride,6,9,coat);
  rect(8+side,38+stride,8,4,ink);
  rect(17+side,38-stride,8,4,ink);
  rect(9,17,14,15,ink);
  rect(10,18,12,10,coat);
  rect(12,18,7,3,light);
  rect(7+side,19,4,10,shadow);
  rect(21+side,20,4,10,shadow);
  rect(7+side,26,3,4,'#b78a65');
  rect(22+side,27,3,4,'#b78a65');
  rect(11,26,10,3,'#b27943');
  if(back || side) {
    const packX=back?11:side>0?8:18;
    rect(packX,17,8,12,'#514b3d');
    rect(packX+1,19,6,7,'#877451');
    rect(packX+1,19,6,2,'#ac976b');
    rect(packX+3,24,2,2,'#bca375');
  }
  rect(10+side*2,8,12,10,ink);
  rect(12+side*2,11,8,6,back?'#696855':'#bd946d');
  rect(8+side*3,5,15,7,'#ba8744');
  rect(10+side*3,3,11,3,'#d6a858');
  rect(9+side*3,6,13,2,'#f0c779');
  rect(8+side*3,10,16,3,'#986f3d');
  if(!back) rect(14+side*4,14,4,2,'#524d3d');
}
