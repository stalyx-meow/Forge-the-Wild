import { addStock,amountIn,BUFFER_LIMIT,facilitySize } from './facilities.ts';
import type { Facility } from './facilities.ts';
import type { ResourceField } from './resources.ts';

const harvestCycle=20;
const fluidsCycle=10;
export const renewableResource=(kind:string)=>kind==='wood'||kind==='berries'||kind==='wheat_seed';

export function stepOperations(facility:Facility,resources:ResourceField,tick:number,facilities:readonly Facility[] = [],
  canAccess:(team:string,x:number,y:number)=>boolean = () => true) {
  if(!facility.enabled) return;
  const kind=facility.kind;
  if(kind==='farm') {
    const grown=facility.cropTicks??0;
    if(grown>=240) {
      if(amountIn(facility.output,'wheat')<=BUFFER_LIMIT-4 && amountIn(facility.output,'wheat_seed')<BUFFER_LIMIT) {
        addStock(facility.output,'wheat',4);addStock(facility.output,'wheat_seed',1);facility.cropTicks=0;
      }
      return;
    }
    if(grown===0&&!amountIn(facility.input,'wheat_seed')) return;
    if(grown%60===0) {
      if(!amountIn(facility.input,'water')) return;
      addStock(facility.input,'water',-1);
    }
    if(grown===0) addStock(facility.input,'wheat_seed',-1);
    facility.cropTicks=grown+1;
    return;
  }
  if(kind==='seeder'||kind==='harvester') {
    if(!facility.powerPPM || tick%20) return;
    const field=facilities.find(value=>value.kind==='farm'&&(value.teamId??'local')===(facility.teamId??'local')&&Math.abs(value.x-facility.x)+Math.abs(value.y-facility.y)<=4);
    if(!field) return;
    if(kind==='seeder'&&amountIn(facility.input,'wheat_seed')&&amountIn(field.input,'wheat_seed')<BUFFER_LIMIT) {
      addStock(facility.input,'wheat_seed',-1);addStock(field.input,'wheat_seed',1);
    } else if(kind==='harvester') {
      for(const [id,count] of Object.entries(field.output)) {
        const transferred=Math.min(count,BUFFER_LIMIT-amountIn(facility.output,id));
        addStock(field.output,id,-transferred);addStock(facility.output,id,transferred);
      }
    }
    return;
  }
  if(kind==='mine'||kind==='forestry'||kind==='water_pump'||kind==='oil_well') {
    if(!facility.powerPPM) return;
    facility.operationCarry=(facility.operationCarry??0)+facility.powerPPM;
    const threshold=(kind==='water_pump'?fluidsCycle:harvestCycle)*1000;
    if(facility.operationCarry<threshold) return;
    facility.operationCarry-=threshold;
    const {width,height}=facilitySize(kind,facility.rotation);
    const margin=kind==='mine'||kind==='oil_well'?0:kind==='forestry'?2:1;
    for(let y=facility.y-margin;y<facility.y+height+margin;y++) for(let x=facility.x-margin;x<facility.x+width+margin;x++) {
      if(x< -0x80000000||x>0x7fffffff||y< -0x80000000||y>0x7fffffff) continue;
      if(!canAccess(facility.teamId??'local',x,y)) continue;
      const tile=resources.tile(x,y);
      if(kind==='water_pump') {
        if((tile.terrain==='lake'||tile.terrain==='river')&&amountIn(facility.output,'water')<BUFFER_LIMIT) {
          addStock(facility.output,'water',Math.min(4,BUFFER_LIMIT-amountIn(facility.output,'water')));
          return;
        }
        continue;
      }
      const resource=tile.resource;
      if(!resource || (kind==='forestry'?resource.kind!=='wood':kind==='oil_well'?resource.kind!=='crude_oil':renewableResource(resource.kind)||resource.kind==='crude_oil') ||
        amountIn(facility.output,resource.kind)>=BUFFER_LIMIT) continue;
      addStock(facility.output,resource.kind,1);
      resources.record(x,y,resource.amount-1,tick,renewableResource(resource.kind));
      return;
    }
  }
  if(tick%fluidsCycle) return;
  if(kind==='reactor') {
    if(facility.operationCarry===undefined || facility.operationCarry===0) {
      if(!amountIn(facility.input,'uranium_fuel') || amountIn(facility.output,'heat_high')>BUFFER_LIMIT-8) return;
      addStock(facility.input,'uranium_fuel',-1);
      facility.operationCarry=12;
    }
    if(amountIn(facility.output,'heat_high')>BUFFER_LIMIT-8) return;
    addStock(facility.output,'heat_high',8);
    facility.operationCarry--;
  }
  if(kind==='heat_source') {
    const fuel=['coal','charcoal'].find(id=>amountIn(facility.input,id)>0);
    if(!fuel || amountIn(facility.output,'heat_high')>BUFFER_LIMIT-4) return;
    addStock(facility.input,fuel,-1);addStock(facility.output,'heat_high',4);
  }
  if(kind==='heat_exchanger') {
    const input=amountIn(facility.input,'heat_high')>=2?'heat_high':amountIn(facility.input,'heat_medium')>=2?'heat_medium':null;
    const output=input==='heat_high'?'heat_medium':'heat_low';
    if(!input || amountIn(facility.output,output)>=BUFFER_LIMIT) return;
    addStock(facility.input,input,-2);addStock(facility.output,output,1);
  }
  if(kind==='boiler') {
    const source=['heat_low','heat_medium','heat_high'].find(id=>amountIn(facility.input,id)>0);
    if(!source || !amountIn(facility.input,'water') || amountIn(facility.output,'steam')>=BUFFER_LIMIT) return;
    addStock(facility.input,'water',-1);addStock(facility.input,source,-1);addStock(facility.output,'steam',1);
  }
}
