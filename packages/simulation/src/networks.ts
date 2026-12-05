import { items,machines,recipes } from '@ie/content';
import { addStock, amountIn, BUFFER_LIMIT } from './facilities.ts';
import type { Facility, Stock } from './facilities.ts';

export const linkKinds={
  item_pipe:'item',smart_pipe:'smart',power_line:'power',liquid_pipe:'liquid',gas_pipe:'gas',heat_pipe:'heat',
} as const;
export type LinkItem=keyof typeof linkKinds;
type Layer=(typeof linkKinds)[LinkItem];
export interface Link {
  item:LinkItem;x:number;y:number;rotation:number;stock:Stock;filter?:string;teamId?:string;
}
interface Endpoint {facility:Facility; direction:string}
const sameTeam=(a:{teamId?:string},b:{teamId?:string})=>(a.teamId??'local')===(b.teamId??'local');
const sides=['north','east','south','west'];
const vectors=[[0,-1],[1,0],[0,1],[-1,0]];
const key=(layer:Layer,x:number,y:number)=>`${layer}:${x},${y}`;
const stockCount=(stock:Stock)=>Object.values(stock).reduce((sum,value)=>sum+value,0);
const first=(stock:Stock,predicate:(id:string)=>boolean)=>Object.keys(stock).sort().find(id=>stock[id]>0&&predicate(id));
const mJPerKwTick=50000;
const batteryCapacity=24*3600000000;
const batteryRate=40*mJPerKwTick;
const efficiency=.9;

export function isLinkItem(item:string):item is LinkItem { return Object.hasOwn(linkKinds,item); }
export function makeLink(item:LinkItem,x:number,y:number,rotation:number):Link {
  return {item,x,y,rotation,stock:{}};
}
export function matchingLayer(layer:Layer,item:string) {
  const kind=items.get(item)?.kind;
  if(layer==='item'||layer==='smart') return kind==='solid'&&!item.startsWith('heat_');
  if(layer==='heat') return item.startsWith('heat_');
  return kind===layer;
}
export function accepts(facility:Facility,item:string) {
  return facility.enabled && acceptsMaterial(facility,item);
}
export function acceptsMaterial(facility:Facility,item:string) {
  if(facility.kind==='warehouse'||facility.kind==='rail_station') return true;
  if(facility.kind==='generator' || facility.kind==='heat_source') return ['coal','charcoal'].includes(item);
  if(facility.kind==='seeder') return item==='wheat_seed';
  if(facility.kind==='turret') return item==='turret_ammo';
  if(facility.kind==='robot_station') return item==='repair_kit'||item==='robot';
  if(facility.kind==='reactor') return item==='uranium_fuel';
  if(facility.kind==='turbine') return item==='steam';
  if(facility.kind==='boiler') return ['water','heat_low','heat_medium','heat_high'].includes(item);
  if(facility.kind==='heat_exchanger') return ['heat_high','heat_medium'].includes(item);
  if(facility.kind==='farm') return item==='water'||item==='wheat_seed';
  if(item.startsWith('heat_') && (recipes.get(facility.recipeId??'')?.heatLevel??0)>0) return item===['','heat_low','heat_medium','heat_high'][recipes.get(facility.recipeId!)!.heatLevel];
  return Object.hasOwn(recipes.get(facility.recipeId??'')?.inputs??{},item);
}
export function inputStore(facility:Facility):Stock {
  return facility.kind==='warehouse'||facility.kind==='rail_station'?facility.output:facility.input;
}

export function externalPort(facility:Pick<Facility,'kind'|'x'|'y'|'rotation'>,port:{x:number;y:number;side:string}) {
  let {x,y}=port;
  let [width,height]=machines.get(facility.kind)!.size;
  for(let turn=0;turn<facility.rotation;turn++) {
    [x,y]=[height-1-y,x];
    [width,height]=[height,width];
  }
  const [dx,dy]=vectors[(sides.indexOf(port.side)+facility.rotation)%4];
  return {x:facility.x+x+dx,y:facility.y+y+dy};
}

export class FacilityNetwork {
  private links:Link[];
  private nodes=new Map<string,Link>();
  private endpoints=new Map<Link,Endpoint[]>();
  private smartPaths=new Map<Link,{next:Link;target:Facility;distance:number}[]>();
  private powerGrids:Facility[][]=[];
  private facilities:Facility[];
  constructor(facilities:Facility[],links:Link[]) {
    this.facilities=[...facilities].sort((a,b)=>a.y-b.y||a.x-b.x);
    this.links=[...links].sort((a,b)=>a.y-b.y||a.x-b.x||a.item.localeCompare(b.item));
    for(const link of this.links) this.nodes.set(key(linkKinds[link.item],link.x,link.y),link);
    for(const facility of this.facilities) {
      for(const port of machines.get(facility.kind)?.ports??[]) {
        const {x,y}=externalPort(facility,port);
        for(const layer of (port.kind==='item'?['item','smart']:[port.kind]) as Layer[]) {
          const link=this.nodes.get(key(layer,x,y));
          if(!link||!sameTeam(link,facility)) continue;
          const list=this.endpoints.get(link)??[];
          list.push({facility,direction:port.direction});
          this.endpoints.set(link,list);
        }
      }
    }
    this.indexPower();
    this.indexSmart();
  }

  private neighbors(link:Link) {
    return vectors.flatMap(([dx,dy])=>{
      const neighbor=this.nodes.get(key(linkKinds[link.item],link.x+dx,link.y+dy));
      return neighbor&&sameTeam(neighbor,link)?[neighbor]:[];
    });
  }

  private indexPower() {
    const seen=new Set<Link>();
    const facilityLinks=new Map<Facility,Link[]>();
    for(const link of this.links.filter(link=>link.item==='power_line')) for(const {facility} of this.endpoints.get(link)??[]) {
      const current=facilityLinks.get(facility)??[];
      current.push(link);facilityLinks.set(facility,current);
    }
    for(const wire of this.links.filter(link=>link.item==='power_line')) {
      if(seen.has(wire)) continue;
      const group=new Set<Facility>(),queue=[wire];seen.add(wire);
      for(const link of queue) {
        const neighbors=this.neighbors(link);
        for(const {facility} of this.endpoints.get(link)??[]) {
          if(group.has(facility)) continue;
          group.add(facility);neighbors.push(...facilityLinks.get(facility)!);
        }
        for(const neighbor of neighbors) if(!seen.has(neighbor)) {seen.add(neighbor);queue.push(neighbor);}
      }
      this.powerGrids.push([...group]);
    }
  }

  private indexSmart() {
    for(const target of this.links.filter(link=>link.item==='smart_pipe')) {
      for(const {facility,direction} of this.endpoints.get(target)??[]) {
        if(direction!=='in') continue;
        const seen=new Set([target]),queue=[{link:target,distance:0}];
        for(const {link,distance} of queue) {
          for(const neighbor of this.neighbors(link)) {
            if(seen.has(neighbor)) continue;
            seen.add(neighbor);queue.push({link:neighbor,distance:distance+1});
            const paths=this.smartPaths.get(neighbor)??[];
            paths.push({next:link,target:facility,distance:distance+1});
            this.smartPaths.set(neighbor,paths);
          }
        }
      }
    }
    for(const paths of this.smartPaths.values()) paths.sort((a,b)=>a.distance-b.distance||a.target.y-b.target.y||a.target.x-b.target.x);
  }

  private targetFor(link:Link,item:string) {
    const endpoint=(this.endpoints.get(link)??[]).find(({facility,direction})=>direction==='in' &&
      accepts(facility,item) && amountIn(inputStore(facility),item)<BUFFER_LIMIT);
    if(endpoint) return {stock:inputStore(endpoint.facility),capacity:BUFFER_LIMIT-amountIn(inputStore(endpoint.facility),item)};
    const layer=linkKinds[link.item];
    const [dx,dy]=vectors[link.rotation];
    const next=layer==='smart'?this.smartPaths.get(link)?.find(path=>accepts(path.target,item)&&amountIn(inputStore(path.target),item)<BUFFER_LIMIT)?.next:
      this.nodes.get(key(layer,link.x+dx,link.y+dy));
    if(!next || !sameTeam(next,link) || (next.filter&&next.filter!==item) ||
       (layer!=='smart'&&layer!=='item'&&Object.keys(next.stock).some(existing=>existing!==item))) return;
    return {stock:next.stock,capacity:8-stockCount(next.stock)};
  }

  stepMaterials() {
    const packets=this.links.map(link=>({link,stock:{...link.stock}}));
    for(const {link,stock} of packets) {
      const layer=linkKinds[link.item];
      if(layer==='power') continue;
      const item=first(stock,id=>matchingLayer(layer,id));
      if(!item) continue;
      const target=this.targetFor(link,item);
      if(!target) continue;
      const amount=Math.max(0,Math.min(stock[item],target.capacity,layer==='item'||layer==='smart'?1:4));
      if(amount) {
        addStock(link.stock,item,-amount);
        addStock(target.stock,item,amount);
      }
    }
    for(const link of this.links) {
      const layer=linkKinds[link.item];
      if(layer==='power'||stockCount(link.stock)>=8) continue;
      const sources=(this.endpoints.get(link)??[]).filter(endpoint=>endpoint.direction==='out' && endpoint.facility.enabled);
      for(const {facility} of sources) {
        const source=facility.kind==='rail_station'?facility.input:facility.output;
        const item=first(source,id=>matchingLayer(layer,id)&&(!link.filter||link.filter===id)&&
          (layer==='item'||layer==='smart'||Object.keys(link.stock).every(existing=>existing===id)));
        if(!item) continue;
        const quantity=Math.min(layer==='item'||layer==='smart'?1:4,8-stockCount(link.stock),source[item]);
        addStock(source,item,-quantity);
        addStock(link.stock,item,quantity);
        break;
      }
    }
  }

  stepEnergy() {
    for(const facility of this.facilities) facility.powerPPM=(machines.get(facility.kind)?.powerKW??0)>0?0:1000;
    for(const grid of this.powerGrids) {
      const active=grid.filter(facility=>facility.enabled);
      const consumer=active.filter(facility=>(machines.get(facility.kind)?.powerKW??0)>0);
      const demand=consumer.reduce((sum,facility)=>sum+machines.get(facility.kind)!.powerKW*mJPerKwTick,0);
      const generators=active.filter(facility=>['generator','turbine','solar_panel','wind_turbine'].includes(facility.kind));
      const stores=active.filter(facility=>facility.kind==='battery');
      const available=generators.map(facility=>{
        const rate=(facility.kind==='generator'?120:facility.kind==='turbine'?200:facility.kind==='solar_panel'?50:70)*mJPerKwTick;
        if(facility.kind==='solar_panel'||facility.kind==='wind_turbine') return {facility,rate,capacity:rate};
        const fuel=facility.kind==='turbine'?'steam':first(facility.input,id=>id==='coal'||id==='charcoal');
        const units=fuel?amountIn(facility.input,fuel):0;
        const perUnit=facility.kind==='turbine'?2500000:2400000000;
        return {facility,rate,capacity:Math.min(rate,(facility.fuelMJ??0)+units*perUnit),fuel,perUnit};
      });
      const generated=available.reduce((sum,generator)=>sum+generator.capacity,0);
      const output=stores.reduce((sum,battery)=>sum+Math.min(batteryRate,Math.floor((battery.energyMJ??0)*efficiency)),0);
      const supplied=Math.min(demand,generated+output);
      const ratio=demand?Math.floor(supplied*1000/demand):1000;
      for(const facility of consumer) facility.powerPPM=ratio;
      let discharge=Math.max(0,supplied-generated);
      for(const battery of stores) {
        if(!discharge) break;
        const chosen=Math.min(discharge,batteryRate,Math.floor((battery.energyMJ??0)*efficiency));
        battery.energyMJ=(battery.energyMJ??0)-Math.ceil(chosen/efficiency);
        discharge-=chosen;
      }
      let surplus=Math.max(0,generated-demand);
      let charging=0;
      for(const battery of stores) {
        if(!surplus) break;
        const chosen=Math.min(surplus,batteryRate,Math.floor((batteryCapacity-(battery.energyMJ??0))/efficiency));
        battery.energyMJ=(battery.energyMJ??0)+Math.floor(chosen*efficiency);
        surplus-=chosen;charging+=chosen;
      }
      let use=Math.min(generated,demand)+charging;
      for(const generator of available) {
        const consumed=Math.min(use,generator.capacity);
        use-=consumed;
        if(!consumed || !generator.perUnit) continue;
        let reserve=generator.facility.fuelMJ??0;
        if(consumed>reserve && generator.fuel) {
          const quantity=Math.ceil((consumed-reserve)/generator.perUnit);
          addStock(generator.facility.input,generator.fuel,-quantity);
          reserve+=quantity*generator.perUnit;
        }
        generator.facility.fuelMJ=reserve-consumed;
      }
    }
  }
}
