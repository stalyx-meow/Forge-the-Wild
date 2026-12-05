import { expect,test } from 'vitest';
import { FacilityNetwork, makeLink } from '../packages/simulation/src/networks.js';
import { makeFacility,stepFacility } from '../packages/simulation/src/facilities.js';

test('directional pipe transports only one hop per tick, and jammed stock is conserved',()=>{
  const kiln=makeFacility('kiln',0,0,0);
  const furnace=makeFacility('furnace',4,0,0);
  kiln.output.charcoal=3;
  const links=[makeLink('item_pipe',2,0,1),makeLink('item_pipe',3,0,1)];
  const network=new FacilityNetwork([kiln,furnace],links);
  network.stepMaterials();
  expect(links[0].stock.charcoal).toBe(1);
  expect(furnace.input.charcoal).toBeUndefined();
  network.stepMaterials();
  expect(links[1].stock.charcoal).toBe(1);
  network.stepMaterials();
  expect(furnace.input.charcoal).toBe(1);
  furnace.input.charcoal=64;
  for(let n=0;n<10;n++) network.stepMaterials();
  expect(links.flatMap(pipe=>Object.entries(pipe.stock)).reduce((total,[,count])=>total+count,0)+
    (kiln.output.charcoal??0)).toBe(2);
});

test('connected electric consumers share power proportionally and stop when their line is cut',()=>{
  const generator=makeFacility('generator',0,0,0);
  generator.input.coal=2;
  const a=makeFacility('blast_furnace',2,-4,0);
  const b=makeFacility('industrial_furnace',-3,-5,0);
  const links=[-3,-2,-1,0,1,2].map(x=>makeLink('power_line',x,-1,0));
  const network=new FacilityNetwork([generator,a,b],links);
  network.stepEnergy();
  expect(a.powerPPM).toBe(b.powerPPM);
  expect(a.powerPPM).toBeGreaterThan(0);
  expect(a.powerPPM).toBeLessThan(1000);
  new FacilityNetwork([generator,a,b],[]).stepEnergy();
  expect(a.powerPPM).toBe(0);
  expect(b.powerPPM).toBe(0);
});

test('automatic coke and ore feeds produce steel in a powered furnace and deliver to storage',()=>{
  const coke=makeFacility('coke_oven',0,0,0),furnace=makeFacility('blast_furnace',3,0,0);
  const warehouse=makeFacility('warehouse',7,0,0),generator=makeFacility('generator',1,5,0);
  coke.input.coal=8; furnace.input.iron_ore=8;generator.input.coal=4;
  const links=[makeLink('item_pipe',2,0,1),makeLink('item_pipe',6,0,1),
    ...[[0,2],[0,3],[0,4],[1,4],[2,4],[3,4],[3,3]].map(([x,y])=>makeLink('power_line',x,y,0))];
  const network=new FacilityNetwork([coke,furnace,warehouse,generator],links);
  for(let tick=1;tick<=720;tick++){
    network.stepEnergy();
    network.stepMaterials();
    for(const machine of [coke,furnace]) stepFacility(machine,tick,[]);
  }
  expect(warehouse.output.steel).toBe(4);
  expect(furnace.input.iron_ore).toBeUndefined();
  expect(coke.input.coal).toBeUndefined();
});

test('intelligent pipes choose a connected destination and fluid pipes buffer a single type',()=>{
  const kiln=makeFacility('kiln',0,0,0);
  const furnace=makeFacility('furnace',5,0,0);
  const pump=makeFacility('water_pump',0,4,0);
  const boiler=makeFacility('boiler',4,5,0);
  const smart=[2,3,4].map(x=>makeLink('smart_pipe',x,0,0));
  const liquid=[makeLink('liquid_pipe',2,4,1),makeLink('liquid_pipe',3,4,1),makeLink('liquid_pipe',4,4,2)];
  kiln.output.charcoal=4;
  pump.output.water=7;
  const network=new FacilityNetwork([kiln,furnace,pump,boiler],[...smart,...liquid]);
  for(let n=0;n<12;n++) network.stepMaterials();
  expect(furnace.input.charcoal).toBe(4);
  expect(boiler.input.water).toBe(7);
});

test('stored surplus powers loads during outage and drains without creating charge',()=>{
  const generator=makeFacility('generator',0,0,0);
  const battery=makeFacility('battery',3,0,0);
  const furnace=makeFacility('blast_furnace',4,-4,0);
  const wires=[2,3,4].map(x=>makeLink('power_line',x,-1,0));
  const network=new FacilityNetwork([generator,battery,furnace],wires);
  generator.input.coal=1;
  furnace.enabled=false;
  for(let n=0;n<20;n++) network.stepEnergy();
  const charged=battery.energyMJ!;
  expect(charged).toBe(36_000_000);
  generator.enabled=false;furnace.enabled=true;
  network.stepEnergy();
  expect(furnace.powerPPM).toBe(666);
  expect(battery.energyMJ).toBeLessThan(charged-2_000_000);
  for(let n=0;n<30;n++) network.stepEnergy();
  expect(furnace.powerPPM).toBe(0);
  expect(battery.energyMJ).toBeGreaterThanOrEqual(0);
});

test('neighboring teams cannot draw from another team’s facility or pipe buffers',()=>{
  const kiln={...makeFacility('kiln',0,0,0),teamId:'north'};
  const furnace={...makeFacility('furnace',4,0,0),teamId:'south'};
  const north={...makeLink('item_pipe',2,0,1),teamId:'north'};
  const south={...makeLink('item_pipe',3,0,1),teamId:'south'};
  kiln.output.charcoal=3;
  const network=new FacilityNetwork([kiln,furnace],[north,south]);
  for(let tick=0;tick<6;tick++) network.stepMaterials();
  expect(north.stock.charcoal).toBe(3);
  expect(south.stock.charcoal).toBeUndefined();
  expect(furnace.input.charcoal).toBeUndefined();

  const foreign={...north,stock:{},teamId:'south'};
  kiln.output.charcoal=3;
  new FacilityNetwork([kiln,furnace],[foreign,south]).stepMaterials();
  expect(foreign.stock).toEqual({});
  expect(kiln.output.charcoal).toBe(3);
});
