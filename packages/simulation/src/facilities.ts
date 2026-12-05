import { items, machines, recipes } from '@ie/content';
import { TICK_RATE } from '@ie/protocol';
import type { Recipe } from '@ie/content';
import type { Production } from './index.ts';

export type Stock = Record<string,number>;
export interface Facility {
  id:string; kind:string; teamId?:string; x:number; y:number; rotation:number;
  enabled:boolean; powerPPM?:number; operationCarry?:number; cropTicks?:number; fuelMJ?:number; energyMJ?:number; recipeId:string|null; input:Stock; output:Stock;
  job:{recipeId:string;left:number;duration:number;carry?:number;heat?:string}|null;
}
export interface Survival { health:number; hunger:number; oxygen:number }
export interface GroundDrop {id:string;x:number;y:number;stock:Stock;teamId?:string;pickupAt?:number}
export const INITIAL_SURVIVAL:Survival={health:100,hunger:100,oxygen:100};
export const facilityId=(x:number,y:number)=>`${x},${y}`;
export const PRIMITIVE_FACILITIES=['workbench','kiln','furnace'];
export const BUFFER_LIMIT=64;

export function facilitySize(kind:string,rotation:number) {
  const [width,height]=machines.get(kind)?.size??[1,1];
  return rotation%2===0?{width,height}:{width:height,height:width};
}
export function containsTile(facility: Facility,x:number,y:number) {
  const {width,height}=facilitySize(facility.kind,facility.rotation);
  return x>=facility.x && y>=facility.y && x<facility.x+width && y<facility.y+height;
}
export function recipeTicks(recipe:Recipe) {return Math.ceil(recipe.seconds*TICK_RATE);}
export const amountIn=(stock:Stock,item:string)=>Object.hasOwn(stock,item)?stock[item]:0;

export function addStock(stock:Stock,item:string,amount:number) {
  const count=amountIn(stock,item)+amount;
  if(count===0) delete stock[item];
  else stock[item]=count;
}
export function makeFacility(kind:string,x:number,y:number,rotation:number):Facility {
  const machine=machines.get(kind)!;
  return {id:facilityId(x,y),kind,x,y,rotation,enabled:true,recipeId:machine.recipes[0]??null,input:{},output:{},job:null};
}
export function stepFacility(facility:Facility,tick:number,events:Production[]) {
  if (!facility.enabled || !facility.recipeId) return;
  const power=(machines.get(facility.kind)?.powerKW??0)>0?facility.powerPPM??0:1000;
  if(!power) return;
  const recipe=recipes.get(facility.job?.recipeId??facility.recipeId);
  if (!recipe) return;
  if (!facility.job) {
    if (Object.entries(recipe.inputs).some(([item,count])=>amountIn(facility.input,item)<count) ||
        Object.entries(recipe.outputs).some(([item,count])=>amountIn(facility.output,item)+count>BUFFER_LIMIT)) return;
    const heat=['','heat_low','heat_medium','heat_high'][recipe.heatLevel];
    if(heat && amountIn(facility.input,heat)<1) return;
    if(heat) addStock(facility.input,heat,-1);
    for (const [item,used] of Object.entries(recipe.inputs)) {
      addStock(facility.input,item,-used);
      events.push({tick,item,used,made:0,source:'plant',teamId:facility.teamId});
    }
    const duration=recipeTicks(recipe);
    facility.job={recipeId:recipe.id,left:duration,duration,...(heat?{heat}:{})};
    return;
  }
  const work=(facility.job.carry??0)+power;
  facility.job.carry=work%1000;
  facility.job.left-=Math.floor(work/1000);
  if (facility.job.left) return;
  for (const [item,made] of Object.entries(recipe.outputs)) {
    addStock(facility.output,item,made);
    events.push({tick,item,used:0,made,source:'plant',teamId:facility.teamId});
  }
  facility.job=null;
}

export function isStock(value:unknown,limit:number):value is Stock {
  return value!==null && typeof value==='object' && !Array.isArray(value) &&
    Object.entries(value).every(([id,count])=>items.has(id) && Number.isSafeInteger(count) && count>0 && count<=limit);
}
