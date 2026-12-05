import { Authority } from '../apps/server/src/authority.ts';
import { expect,test } from 'vitest';
import { FacilityNetwork, makeLink } from '../packages/simulation/src/networks.js';

import { createMultiplayerSimulation, Simulation } from '../packages/simulation/src/index.js';

import { createEconomy,applyEconomyCommand,createPublicOrder } from '../packages/simulation/src/economy.js';
import { createRailway,placeRailTile,addRailStation,addRailTrain,stepRailway } from '../packages/simulation/src/railway.js';
import { stepFreight } from '../packages/simulation/src/freight.js';
import { ResourceField } from '../packages/simulation/src/resources.js';
import { stepOperations } from '../packages/simulation/src/operations.js';
import { makeFacility,stepFacility } from '../packages/simulation/src/facilities.js';
import { createWorld } from '../packages/world/src/index.js';

test('farming needs seed and water, harvest is automated, and wheat becomes food',()=>{
  const world=new ResourceField(createWorld(285));
  const farm=makeFacility('farm',0,0,0);
  const harvester=makeFacility('harvester',1,0,0);harvester.powerPPM=1000;
  const kitchen=makeFacility('food_plant',0,3,0);kitchen.powerPPM=1000;
  farm.input.wheat_seed=1;
  for(let n=1;n<300;n++) stepOperations(farm,world,n);
  expect(farm.cropTicks).toBeUndefined();
  farm.input.water=4;
  for(let n=1;n<=260;n++){
    stepOperations(farm,world,n);
    stepOperations(harvester,world,n,[farm]);
  }
  expect(harvester.output.wheat).toBe(4);
  expect(harvester.output.wheat_seed).toBe(1);
  kitchen.input.wheat=harvester.output.wheat;
  for(let n=1;n<150;n++) stepFacility(kitchen,n,[]);
  expect(kitchen.output.food).toBe(2);
});

test('rail transport settles a public order only after the actual carriage arrives',()=>{
  const railway=createRailway();
  for(let x=0;x<=35;x++) expect(placeRailTile(railway,x,0)).toBe(true);
  addRailStation(railway,{id:'source',x:0,y:0});addRailStation(railway,{id:'destination',x:35,y:0});
  addRailTrain(railway,{id:'train-one',stationId:'source',capacity:64,
    stops:[{stationId:'source'},{stationId:'destination'}]});
  const economy=createEconomy([{id:'local',balance:0}],[
    {id:'source',teamId:'local',stock:{steel:4}},{id:'destination',teamId:null,stock:{}},
  ]);
  const actor={teamId:'local',finance:true,diplomacy:true};
  const bid=createPublicOrder(economy,{stationId:'destination',item:'steel',amount:4,unitPrice:20,expiresAt:1000});
  const ask=applyEconomyCommand(economy,actor,'ask',{kind:'orderCreate',side:'sell',stationId:'source',item:'steel',amount:4,unitPrice:20,expiresAt:1000});
  if(!bid.ok||!ask.ok) throw new Error('Order setup');
  expect(applyEconomyCommand(economy,actor,'match',{kind:'orderMatch',buyOrderId:bid.id!,sellOrderId:ask.id!,amount:4}).ok).toBe(true);
  for(let tick=1;tick<=2;tick++){stepFreight(economy,railway,tick);stepRailway(railway,tick);}
  expect(economy.teams.local.balance).toBe(0);
  expect(Object.values(economy.shipments)[0].inTransit).toBe(4);
  for(let tick=3;tick<=45;tick++){stepFreight(economy,railway,tick);stepRailway(railway,tick);}
  expect(economy.teams.local.balance).toBe(80);
  expect(Object.values(economy.shipments)[0].delivered).toBe(4);
  expect(railway.trains['train-one'].marketLoad).toBe(0);
});

test('a room checkpoint retains private participant state and shared assets, without moving offline players',()=>{
  const sim = createMultiplayerSimulation(285);
  sim.join('alice','alpha');
  sim.join('bob','beta');
  expect(sim.dispatchPlayer('alice',{v:1,type:'command',seq:0,requestId:'make',payload:{action:'craft',recipeId:'build_workbench',amount:1}}).type).toBe('ack');
  for(let n=0;n<43;n++) sim.step();
  expect(sim.dispatchPlayer('alice',{v:1,type:'command',seq:1,requestId:'place',payload:{action:'place',kind:'workbench',x:1,y:0,rotation:0}}).type).toBe('ack');
  sim.dispatchPlayer('alice',{v:1,type:'input',seq:3,payload:{x:-1,y:0,sprint:true}});
  for(let n=0;n<12;n++) sim.step();
  const restored=createMultiplayerSimulation(285);
  restored.restoreRoom(JSON.parse(JSON.stringify(sim.roomCheckpoint())));
  expect(restored.snapshotWorld().players).toEqual({});
  restored.join('alice','alpha');
  restored.join('bob','beta');
  const position=restored.snapshotPlayer('alice').player?.x;
  restored.step();
  expect(restored.snapshotPlayer('alice').player?.x).toBe(position);
  expect(restored.snapshotPlayer('alice').inventory.wood).toBe(44);
  expect(restored.snapshotPlayer('bob').inventory.wood).toBe(48);
  expect(restored.snapshotWorld().facilities?.[0]).toMatchObject({id:'1,0',teamId:'alpha'});
});

test('reactor heat flows through boiler steam and then turbine power',()=>{
  const resources=new ResourceField(createWorld(285));
  const reactor=makeFacility('reactor',0,0,0);
  const boiler=makeFacility('boiler',5,5,0);
  const turbine=makeFacility('turbine',8,9,0);
  const load=makeFacility('coke_oven',10,5,0);
  reactor.input.uranium_fuel=1;
  boiler.input.water=8;
  const links=[
    makeLink('heat_pipe',3,4,2),makeLink('heat_pipe',3,5,1),makeLink('heat_pipe',4,5,1),
    makeLink('gas_pipe',7,7,1),makeLink('gas_pipe',8,7,2),makeLink('gas_pipe',8,8,2),
    makeLink('power_line',10,8,0),makeLink('power_line',10,7,0),
  ];
  const network=new FacilityNetwork([reactor,boiler,turbine,load],links);
  let supplied=false;
  for(let tick=1;tick<151;tick++) {
    network.stepEnergy();
    supplied ||= (load.powerPPM??0)>0;
    network.stepMaterials();
    stepOperations(reactor,resources,tick);
    stepOperations(boiler,resources,tick);
  }
  expect(supplied).toBe(true);
  expect(reactor.input.uranium_fuel).toBeUndefined();
  expect(boiler.input.water??0).toBeLessThan(8);
});

test('powered extraction consumes exactly one finite unit, while forestry retains a regeneration deadline',()=>{
  const world=createWorld(285);
  const field=new ResourceField(world);
  const miner=makeFacility('mine',-7,3,0);miner.powerPPM=1000;
  const forester=makeFacility('forestry',-8,-2,0);forester.powerPPM=1000;
  let oreTile:{x:number;y:number}|undefined;
  for(let y=3;y<5&&!oreTile;y++) for(let x=-7;x< -5;x++) if(world.tile(x,y).resource) {oreTile={x,y};break;}
  expect(oreTile).toBeDefined();
  const old=world.tile(oreTile!.x,oreTile!.y).resource!.amount;
  for(let n=1;n<=20;n++) stepOperations(miner,field,n);
  expect(miner.output.stone).toBe(1);
  expect(field.tile(oreTile!.x,oreTile!.y).resource?.amount).toBe(old-1);
  for(let n=1;n<=840;n++) stepOperations(forester,field,n);
  expect(forester.output.wood).toBeGreaterThan(0);
  expect(field.snapshot().some(tile=>tile.amount===0&&Number.isInteger(tile.regrowAt))).toBe(true);
});

test('room robots spend only team stock and validate every tile before publishing their builds',()=>{
  const world={...createWorld(285),tile:(x:number,y:number)=>({x,y,terrain:'grassland' as const,variation:0,resource:null})};
  const sim=new Simulation(world,undefined,{primitive:true});
  const authority=new Authority(sim);
  const alpha={playerId:'alice',teamId:'alpha',role:'builder' as const};
  const beta={playerId:'bob',teamId:'beta',role:'builder' as const};
  authority.join(alpha);
  authority.join(beta);
  const room=sim.roomCheckpoint();
  room.world.facilities=[
    {...makeFacility('warehouse',-4,-1,0),teamId:'alpha',output:{kiln:2}},
    {...makeFacility('robot_station',1,1,0),teamId:'alpha',input:{robot:1}},
    {...makeFacility('solar_panel',-1,4,0),teamId:'alpha'},
    {...makeFacility('wall',2,-3,0),teamId:'beta'},
  ];
  room.world.links=[{...makeLink('power_line',1,4,0),teamId:'alpha'}];
  sim.restoreRoom(room);
  authority.join(alpha);
  authority.join(beta);
  sim.setTerritoryResolver((x,y)=>x===4&&y===-3?'beta':undefined);
  authority.advance(()=>{});
  const blueprint=JSON.stringify({version:1,width:2,height:2,
    facilities:[{kind:'kiln',x:0,y:0,rotation:0,recipeId:'charcoal'}],links:[],rail:[]});
  const submit=(seq:number,payload:object)=>authority.submit(alpha,{v:1,type:'command',seq,requestId:`robots-${seq}`,payload});
  submit(0,{action:'blueprintPlace',entityId:'-4,-1',blueprint,x:3,y:-3});
  submit(1,{action:'blueprintPlace',entityId:'-4,-1',blueprint,x:3,y:-1});
  submit(2,{action:'robotRemove',entityId:'2,-3',depotId:'-4,-1'});
  const results:string[]=[];
  for(let n=0;n<45;n++) authority.advance((_,reply)=>results.push(reply.type));
  expect(results).toEqual(['ack','ack','reject']);
  const own=authority.privateSnapshot(alpha);
  expect(own?.robots?.jobs['robot-1']).toMatchObject({status:'blocked',reason:'unauthorized'});
  expect(own?.robots?.jobs['robot-2'].status).toBe('complete');
  expect(own?.facilities?.find(facility=>facility.id==='-4,-1')?.output.kiln).toBe(1);
  expect(authority.publicWorld().facilities).toContainEqual(expect.objectContaining({id:'3,-1',teamId:'alpha'}));
  expect(authority.privateSnapshot(beta)?.robots?.jobs).toEqual({});
  expect(authority.privateSnapshot(beta)?.facilities?.map(facility=>facility.id)).toEqual(['2,-3']);
});

test('room death drops remain recoverable by the owning team even at a shared spawn',()=>{
  const sim=createMultiplayerSimulation(285);
  const authority=new Authority(sim);
  const alpha={playerId:'alice',teamId:'alpha',role:'member' as const};
  const beta={playerId:'bob',teamId:'beta',role:'member' as const};
  authority.join(alpha);
  authority.join(beta);
  const room=sim.roomCheckpoint();
  room.participants[0].personal.survival={health:1,hunger:0,oxygen:100};
  sim.restoreRoom(room);
  authority.join(alpha);
  authority.join(beta);
  for(let tick=0;tick<20;tick++) authority.advance(()=>{});
  expect(authority.privateSnapshot(alpha)?.drops?.[0].stock.stone).toBe(32);
  expect(authority.privateSnapshot(beta)?.drops).toEqual([]);
  for(const account of [alpha,beta]) {
    authority.submit(account,{v:1,type:'command',seq:0,requestId:'recover',payload:{action:'recover',entityId:'0,0'}});
  }
  const result:Record<string,string>={};
  authority.advance((id,reply)=>{result[id]=reply.type;});
  expect(result).toEqual({alice:'ack',bob:'reject'});
  expect(authority.privateSnapshot(alpha)?.inventory.stone).toBe(32);
  expect(authority.privateSnapshot(alpha)?.drops).toEqual([]);
});
