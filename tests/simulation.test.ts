import { expect, test } from 'vitest';
import { machines, recipes, validateContent } from '../packages/content/src/index.js';
import { parseCommand } from '../packages/protocol/src/index.js';
import { Simulation } from '../packages/simulation/src/index.js';

test('seed references and port boundaries are valid', () => {
  expect(validateContent()).toEqual([]);
});

test('protocol rejects malformed or extra client state', () => {
  const command = {v:1, type:'command', seq:0, requestId:'test', payload:{action:'craft', recipeId:'planks', amount:2}};
  expect(parseCommand(command)).toEqual(command);
  expect(parseCommand({...command, payload:{...command.payload, amount:-1}})).toBeUndefined();
  expect(parseCommand({...command, payload:{...command.payload, inventory:{wood:100}}})).toBeUndefined();
});

test('craft reserves input atomically and deduplicates per player', () => {
  const sim = new Simulation();
  const command = {v:1, type:'command', seq:0, requestId:'work', payload:{action:'craft', recipeId:'planks', amount:2}};
  expect(sim.dispatch('operator', command).type).toBe('ack');
  expect(sim.dispatch('operator', command).type).toBe('ack');
  expect(sim.dispatch('visitor', command)).toMatchObject({type:'reject', code:'NO_PERMISSION'});
  expect(sim.snapshot().inventory.wood).toBe(46);
  expect(sim.snapshot().inventory.plank).toBe(12);
  for (let tick=0;tick<80;tick++) sim.step();
  expect(sim.snapshot().inventory.plank).toBe(16);
  expect(sim.snapshot().queue).toHaveLength(0);
});

test('same ordered inputs yield equal snapshots and rejection leaves inventory intact', () => {
  const first = new Simulation();
  const second = new Simulation();
  for (const sim of [first, second]) {
    expect(sim.dispatch('operator', {v:1,type:'command',seq:0,requestId:'bulk',payload:{action:'craft',recipeId:'gear_hand',amount:99}})).toMatchObject({type:'reject',code:'INSUFFICIENT'});
    sim.step();
  }
  expect(first.snapshot()).toEqual(second.snapshot());
  expect(first.snapshot().inventory.wood).toBe(48);
});

test('competing slot transfers use the current amount and preserve stock', () => {
  const sim = new Simulation();
  const command = {v:1,type:'command',seq:0,requestId:'move-1',payload:{action:'transfer',fromSlot:0,toSlot:10,amount:24}};
  expect(sim.dispatch('operator', command).type).toBe('ack');
  expect(sim.dispatch('operator', {...command,seq:1,requestId:'move-2',payload:{...command.payload,amount:25}})).toMatchObject({type:'reject',code:'INVALID'});
  const state = sim.snapshot();
  expect(state.slots[0]).toEqual({id:'wood',amount:24});
  expect(state.slots[10]).toEqual({id:'wood',amount:24});
  expect(state.inventory.wood).toBe(48);
});

test('advanced gameplay actions round trip through the shared command parser',()=>{
  const actions=[
    {action:'linkBuild',itemId:'item_pipe',x:-1,y:0,rotation:1},
    {action:'linkFilter',itemId:'item_pipe',x:-1,y:0,filter:''},
    {action:'railBuild',x:-2,y:0},
    {action:'railDock',entityId:'-5,0',x:-6,y:0},
    {action:'trainBuild',entityId:'-5,0',destination:'32,0',itemId:'steel',amount:4,trainId:'freight'},
    {action:'tradeRegister',entityId:'32,0',publicDepot:false},
    {action:'tradeCreate',entityId:'32,0',side:'sell',itemId:'steel',amount:4,price:20},
    {action:'tradeMatch',buyId:'order-1',sellId:'order-2',amount:4},
    {action:'tradeCancel',orderId:'order-2'},
    {action:'diplomacy',kind:'declareWar',teamId:'south'},
    {action:'attack',entityId:'-5,0'},
  ];
  for(const payload of actions) {
    const command={v:1,type:'command',seq:0,requestId:'action',payload};
    expect(parseCommand(command)?.payload).toEqual(payload);
    expect(parseCommand({...command,payload:{...payload,untrusted:true}})).toBeUndefined();
  }
});

test('every recipe output has a path from the starting resources and equipment',()=>{
  const available=new Set(['workbench','wood','stone','berries','wheat_seed']);
  const naturalSupply=[
    {needs:['stone_pickaxe'], gives:['coal','iron_ore','copper_ore','bauxite','sand','quartz','limestone','uranium_ore']},
    {needs:['generator','power_line','coal'], gives:['powered']},
    {needs:['powered','water_pump'], gives:['water']},
    {needs:['powered','oil_well'], gives:['crude_oil']},
    {needs:['farm','wheat_seed','water'], gives:['wheat']},
    {needs:['heat_source','coal'], gives:['heat_high']},
    {needs:['heat_exchanger','heat_high'], gives:['heat_medium']},
    {needs:['heat_exchanger','heat_medium'], gives:['heat_low']},
    {needs:['boiler','water','heat_high'], gives:['steam']},
  ];
  let count=0;
  while(count<available.size) {
    count=available.size;
    for(const {needs,gives} of naturalSupply) {
      if(needs.every(id=>available.has(id))) for(const id of gives) available.add(id);
    }
    for(const recipe of recipes.values()) {
      if(!available.has(recipe.machine)||!Object.keys(recipe.inputs).every(id=>available.has(id))) continue;
      if(machines.get(recipe.machine)!.powerKW&&!available.has('powered')) continue;
      if(recipe.heatLevel&&!available.has(['','heat_low','heat_medium','heat_high'][recipe.heatLevel])) continue;
      for(const id of Object.keys(recipe.outputs)) available.add(id);
    }
  }
  const outputs=new Set([...recipes.values()].flatMap(recipe=>Object.keys(recipe.outputs)));
  expect([...outputs].filter(id=>!available.has(id)).sort()).toEqual([]);
});
