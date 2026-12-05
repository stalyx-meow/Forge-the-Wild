import { performance } from 'node:perf_hooks';
import { createMultiplayerSimulation } from '../packages/simulation/src/index.ts';
import { makeFacility,stepFacility } from '../packages/simulation/src/facilities.ts';
import { FacilityNetwork,makeLink } from '../packages/simulation/src/networks.ts';

function measure(kind:string,size:number,operation:()=>void,iterations=120) {
  for(let n=0;n<10;n++) operation();
  const times=[];
  for(let n=0;n<iterations;n++) {
    const start=performance.now();
    operation();
    times.push(performance.now()-start);
  }
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({kind,size,iterations,p95Ms:Number(times[Math.ceil(times.length*.95)-1].toFixed(3))}));
}
for(const size of [1000,10000]) {
  const facilities=Array.from({length:size},(_,index)=>makeFacility('kiln',(index%100)*3,Math.floor(index/100)*3,0));
  const links=facilities.map(f=>makeLink('item_pipe',f.x+2,f.y,1));
  for(const facility of facilities) facility.input.wood=64;
  const network=new FacilityNetwork(facilities,links);
  let tick=0;
  measure('connected-facility-core',size,()=>{
    network.stepEnergy();network.stepMaterials();
    for(const facility of facilities) stepFacility(facility,tick,[]);
    tick++;
  });
}
for(const size of [1,8,32]) {
  const sim=createMultiplayerSimulation(285);
  const ids=Array.from({length:size},(_,index)=>'bench-'+index);
  for(const id of ids) sim.join(id,'bench-team');
  measure('authority-simulation-and-json-snapshots',size,()=>{
    sim.step();
    JSON.stringify(sim.snapshotWorld());
    for(const id of ids) JSON.stringify(sim.snapshotPlayer(id));
  });
}
