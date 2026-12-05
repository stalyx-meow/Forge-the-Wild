import { expect, it } from 'vitest';
import { createDefense, isDefense, stepDefense } from '../packages/simulation/src/defense.ts';
import type { DefenseFacility } from '../packages/simulation/src/defense.ts';

function facility(id:string,kind:string,x:number,y:number,input:Record<string,number>={}):DefenseFacility {
  return {id,kind,x,y,width:1,height:1,enabled:true,input};
}

it('spawns the same timed wave from the same save and protects the safe starting area',()=>{
  const defense=createDefense({intervalTicks:20,seed:285});
  const facilities=[facility('spawn','warehouse',0,0),facility('outpost','warehouse',20,0)];
  for(let tick=1;tick<20;tick++) expect(stepDefense(defense,tick,facilities)).toEqual([]);
  const restored=structuredClone(defense);
  const wave=stepDefense(defense,20,facilities);
  expect(wave).toEqual([expect.objectContaining({kind:'wave',teamId:'local',count:1})]);
  expect(stepDefense(restored,20,[...facilities].reverse())).toEqual(wave);
  expect(restored).toEqual(defense);
  expect(Object.values(defense.creatures).every(creature=>Math.abs(creature.x)+Math.abs(creature.y)>4)).toBe(true);
  for(let tick=21;tick<40;tick++) stepDefense(defense,tick,facilities);
  expect(defense.health.spawn).toBeUndefined();
});

it('consumes actual ammunition to defeat a creature and leaves empty turrets inactive',()=>{
  const defense=createDefense({intervalTicks:20,seed:285});
  const turret=facility('guard','turret',20,0);
  for(let tick=1;tick<=23;tick++) stepDefense(defense,tick,[turret]);
  expect(Object.values(defense.creatures)).toHaveLength(1);
  turret.input.turret_ammo=2;
  const events=[];
  for(let tick=24;tick<40;tick++) events.push(...stepDefense(defense,tick,[turret]));
  expect(events).toContainEqual(expect.objectContaining({kind:'defeated',facilityId:'guard'}));
  expect(Object.keys(defense.creatures)).toHaveLength(0);
  expect(turret.input).toEqual({});
});

it('damages walls before facilities behind them and repairs only actual damage',()=>{
  const defense=createDefense({intervalTicks:20,seed:285,enabled:false});
  const wall=facility('wall','wall',19,0);
  const depot=facility('depot','warehouse',20,0);
  const repair=facility('repair','robot_station',20,1,{repair_kit:1});
  defense.creatures.invader={id:'invader',teamId:'local',x:18,y:0,health:12};
  const facilities=[wall,depot,repair];
  const events=stepDefense(defense,20,facilities);
  expect(events).toContainEqual(expect.objectContaining({kind:'damaged',facilityId:'wall'}));
  expect(events).toContainEqual(expect.objectContaining({kind:'repaired',facilityId:'wall'}));
  expect(repair.input).toEqual({});
  expect(defense.health.depot).toBeUndefined();
  delete defense.creatures.invader;
  repair.input.repair_kit=2;
  stepDefense(defense,40,facilities);
  expect(repair.input.repair_kit).toBe(2);
});

it('waits for a legal spawn tile and retains disabled wave configuration on reload',()=>{
  const defense=createDefense({intervalTicks:10,safeRadius:0});
  const facilities=[facility('depot','warehouse',20,0)];
  expect(stepDefense(defense,10,facilities,()=>true)).toEqual([]);
  expect(Object.keys(defense.creatures)).toHaveLength(0);
  expect(stepDefense(defense,20,facilities)).toContainEqual(expect.objectContaining({kind:'wave'}));
  const disabled=createDefense({intervalTicks:10,enabled:false});
  expect(stepDefense(disabled,10,facilities)).toEqual([]);
});

it('lets a wave approach a machine without damaging it',()=>{
  const defense=createDefense({enabled:false,safeRadius:0});
  const kiln=facility('kiln','kiln',10,0);
  defense.creatures.invader={id:'invader',teamId:'local',x:9,y:0,health:12};
  expect(stepDefense(defense,20,[kiln])).toEqual([]);
  expect(defense.health).toEqual({});
});

it('validates saved waves and rejects overlapping creatures or invalid health',()=>{
  const defense=createDefense({intervalTicks:20,difficulty:2,seed:285});
  stepDefense(defense,20,[facility('depot','warehouse',20,0)]);
  expect(isDefense(JSON.parse(JSON.stringify(defense)))).toBe(true);
  const [a,b]=Object.values(defense.creatures);
  b.x=a.x;
  b.y=a.y;
  expect(isDefense(defense)).toBe(false);
  b.x+=10;
  defense.health.depot=-1;
  expect(isDefense(defense)).toBe(false);
});
