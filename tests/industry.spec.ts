import { expect,test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Simulation } from '../packages/simulation/src/index.ts';
import type { ExpeditionSave } from '../packages/simulation/src/index.ts';
import { makeFacility } from '../packages/simulation/src/facilities.ts';
import { makeLink } from '../packages/simulation/src/networks.ts';
import { createWorld } from '../packages/world/src/index.ts';

async function openSite(page:Page,save:ExpeditionSave) {
  await page.setViewportSize({width:1920,height:1080});
  await page.goto(`/?world=${save.seed}`);
  await page.evaluate(state=>new Promise<void>((resolve,reject)=>{
    const request=indexedDB.open('industrial-era-expeditions',2);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('worlds');
      request.result.createObjectStore('previous-format');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('worlds','readwrite');
      tx.objectStore('worlds').put({revision:1,state},state.seed);
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  }),save);
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
}

test('an operating steel line reports industrial production and delivers steel for collection',async ({page})=>{
  const sim=new Simulation(createWorld(285),undefined,{primitive:true});
  const state=sim.expeditionSave();
  const coke=makeFacility('coke_oven',-7,-4,0);
  const furnace=makeFacility('blast_furnace',-4,-4,0);
  const warehouse=makeFacility('warehouse',0,-4,0);
  const generator=makeFacility('generator',-6,1,0);
  const station=makeFacility('rail_station',-3,1,0);
  station.input.iron_ingot=2;
  station.output.steel=1;
  coke.input.coal=8;
  furnace.input.iron_ore=8;
  generator.input.coal=4;
  state.facilities=[coke,furnace,warehouse,generator,station];
  state.links=[makeLink('item_pipe',-5,-4,1),makeLink('item_pipe',-1,-4,1),
    ...[[0,2],[0,3],[0,4],[1,4],[2,4],[3,4],[3,3]].map(([x,y])=>makeLink('power_line',x-7,y-4,0))];
  sim.restoreExpedition(state);
  for(let tick=0;tick<720;tick++) sim.step();
  const workingSite=sim.expeditionSave();
  expect(workingSite.facilities?.find(facility=>facility.kind==='warehouse')?.output.steel).toBe(4);

  await openSite(page,workingSite);
  await page.keyboard.press('p');
  const stats=page.getByRole('dialog',{name:'工区生产统计'});
  await stats.getByLabel('区域').selectOption('plant');
  await stats.getByLabel('搜索统计物品').fill('钢材');
  await expect(stats.getByRole('row',{name:/钢材.*4/})).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-industrial-steel.png'});
  await stats.getByLabel('区域').selectOption('hand');
  await expect(stats.getByText('所选范围暂无生产事件。')).toBeVisible();
  await stats.getByRole('button',{name:'关闭窗口'}).click();
  const map=page.locator('.survey-canvas');
  const bounds=(await map.boundingBox())!;
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2-4*Math.max(bounds.width/32,bounds.height/22));
  await expect(page.getByLabel('所选坐标')).toHaveText('0, -4');
  const controls=page.getByRole('complementary',{name:'勘测控制'});
  await expect(controls.getByRole('heading',{name:'仓库'})).toBeVisible();
  await expect(controls.getByText('钢材 × 4')).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-machine-hover.png'});
  await page.getByRole('button',{name:'打开仓库'}).click();
  await page.getByRole('dialog',{name:'仓库'}).getByRole('button',{name:'取出钢材'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(page.getByRole('button',{name:'钢材，4'})).toBeVisible();
  await page.getByRole('dialog',{name:'背包与制造'}).getByRole('button',{name:'关闭窗口'}).click();
  await map.click({position:{x:bounds.width/2-3*Math.max(bounds.width/32,bounds.height/22),y:bounds.height/2+Math.max(bounds.width/32,bounds.height/22)}});
  await expect(page.getByLabel('所选坐标')).toHaveText('-3, 1');
  await page.keyboard.press('f');
  const stationWindow=page.getByRole('dialog',{name:'铁路站'});
  await expect(stationWindow.getByRole('button',{name:'撤回钢材'})).toBeVisible();
  await stationWindow.getByRole('button',{name:'取出铁锭'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(page.getByRole('button',{name:'铁锭，2'})).toBeVisible();
  await page.getByRole('dialog',{name:'背包与制造'}).getByRole('button',{name:'关闭窗口'}).click();
  await page.getByRole('button',{name:'工区管理'}).click();
  const management=page.getByRole('dialog',{name:'工区管理'});
  await management.getByRole('button',{name:'工业百科'}).click();
  await management.getByRole('textbox',{name:'物品'}).fill('油井');
  await expect(management.getByRole('row',{name:/齿轮 × 2.*油井 × 1/})).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-industrial-reference.png'});
  await management.getByRole('row',{name:/齿轮 × 2.*油井 × 1/}).getByRole('button',{name:'齿轮 × 2',exact:true}).click();
  await expect(management.getByRole('heading',{name:'齿轮',exact:true})).toBeVisible();
  await expect(management.getByRole('row',{name:/装配机.*钢板 × 2/})).toBeVisible();
  await management.getByRole('button',{name:'返回配方列表'}).click();
  await expect(management.getByRole('textbox',{name:'物品'})).toHaveValue('油井');
});

test('a furnace starts after it receives ore from a pipe and charcoal from the backpack',async ({page})=>{
  const sim=new Simulation(createWorld(285),undefined,{primitive:true});
  const save=sim.expeditionSave();
  const furnace=makeFacility('furnace',1,-2,0);
  const warehouse=makeFacility('warehouse',-3,-2,0);
  warehouse.output.iron_ore=2;
  save.facilities=[furnace,warehouse];
  save.slots[0]={id:'charcoal',amount:1};
  save.slots[1]={id:'item_pipe',amount:1};
  save.links=[];
  await openSite(page,save);
  const map=page.locator('.survey-canvas');
  const bounds=(await map.boundingBox())!;
  const tile=Math.max(bounds.width/32,bounds.height/22);
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2-2*tile);
  await page.keyboard.press('b');
  await expect(page.getByLabel('待放置设备')).toHaveValue('item_pipe');
  const connections=page.getByRole('group',{name:'附近设备端口'});
  await expect(connections.getByText('仓库 · 物品输出 · 0, -2')).toBeVisible();
  await expect(connections.getByText('简易熔炉 · 物品输入 · 0, -2')).toBeVisible();
  await page.keyboard.press('r');
  await expect(page.getByRole('button',{name:'转动建造方向'})).toHaveText(/→/);
  await expect(page.locator('.survey-build-preview')).toHaveText('→');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-phase09-pipe-ports.png'});
  await page.keyboard.press('Enter');
  await page.mouse.move(bounds.x+bounds.width/2+tile,bounds.y+bounds.height/2-2*tile);
  await page.keyboard.press('f');
  const panel=page.getByRole('dialog',{name:'简易熔炉'});
  await expect(panel.getByText('缓存 2 · 单批 2 · 背包 0')).toBeVisible();
  await expect(panel.getByRole('button',{name:'装入铁矿石'})).toBeDisabled();
  await expect(panel.getByLabel('设备状态')).toHaveText('缺料');
  const recipeChoices=panel.getByRole('group',{name:'设备配方'});
  await expect(recipeChoices.getByRole('button',{name:'铁锭 × 1'})).toHaveAttribute('aria-pressed','true');
  await expect(recipeChoices.getByRole('button',{name:'铜锭 × 1'})).toBeEnabled();
  await panel.getByRole('button',{name:'装入木炭'}).click();
  await expect(panel.getByLabel('设备状态')).toHaveText('运行中');
  await expect(recipeChoices.getByRole('button',{name:'铜锭 × 1'})).toBeDisabled();
  await expect(panel.getByText('本批生产完成后可切换配方。')).toBeVisible();
  for(const [width,height] of [[1920,1080],[1440,900],[1280,720],[390,844]]) {
    await page.setViewportSize({width,height});
    await expect(panel.getByRole('button',{name:'关闭窗口'})).toBeInViewport();
    await page.screenshot({path:`artifacts/screenshots/${width}x${height}-machine-console.png`});
  }
  await expect(panel.getByRole('button',{name:'取出铁锭'})).toBeVisible({timeout:12000});
  await panel.getByRole('button',{name:'取出铁锭'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(page.getByRole('button',{name:'铁锭，1'})).toBeVisible();
});

test('the furnace supports custom amounts and filling the remaining cache in one action',async ({page})=>{
  const save=new Simulation(createWorld(285),undefined,{primitive:true}).expeditionSave();
  const furnace=makeFacility('furnace',1,-2,0);
  furnace.enabled=false;
  save.facilities=[furnace];
  save.slots[0]={id:'iron_ore',amount:70};
  save.slots[1]={id:'charcoal',amount:8};
  save.slots[2]={id:'furnace',amount:1};
  await openSite(page,save);
  await page.keyboard.press('b');
  await expect(page.getByText('占地 2 × 2 格')).toBeVisible();
  await page.getByRole('button',{name:'放置设备'}).click();
  await expect(page.getByRole('status').filter({hasText:'有角色站在设备占地内，请先让开。'})).toBeVisible();
  const bounds=(await page.locator('.survey-canvas').boundingBox())!;
  const tile=Math.max(bounds.width/32,bounds.height/22);
  await page.mouse.move(bounds.x+bounds.width/2+tile,bounds.y+bounds.height/2-2*tile);
  await page.keyboard.press('f');
  const panel=page.getByRole('dialog',{name:'简易熔炉'});
  const choices=panel.getByRole('group',{name:'设备配方'});
  await choices.getByRole('button',{name:'铜锭 × 1'}).click();
  await expect(choices.getByRole('button',{name:'铜锭 × 1'})).toHaveAttribute('aria-pressed','true');
  await choices.getByRole('button',{name:'铁锭 × 1'}).click();
  await panel.getByRole('spinbutton',{name:'铁矿石装入数量'}).fill('12');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-furnace-batch-loading.png'});
  await panel.getByRole('button',{name:'装入铁矿石',exact:true}).click();
  await expect(panel.getByText('缓存 12 · 单批 2 · 背包 58')).toBeVisible();
  await panel.getByRole('button',{name:'装满铁矿石',exact:true}).click();
  await expect(panel.getByText('缓存 64 · 单批 2 · 背包 6')).toBeVisible();
  await expect(panel.getByRole('button',{name:'装满铁矿石',exact:true})).toBeDisabled();
  await expect(panel.getByLabel('设备状态')).toHaveText('暂停');
});

test('the active world renders a defense creature beside the factory playfield',async ({page})=>{
  const save=new Simulation(createWorld(285),undefined,{primitive:true}).expeditionSave();
  save.facilities=[makeFacility('warehouse',0,-4,0)];
  if(!save.defense) throw new Error('Expected defense state in the expedition');
  save.defense.creatures.scout={id:'scout',teamId:'local',x:3,y:-4,health:8};
  await openSite(page,save);
  await expect(page.locator('.survey-canvas')).toHaveAttribute('data-atlas','ready');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-phase09-defense-scout.png'});
});

test('a legacy destroyed kiln resumes after load and its panel has no durability',async ({page})=>{
  const save=new Simulation(createWorld(285),undefined,{primitive:true}).expeditionSave();
  const ruined=makeFacility('kiln',1,-2,0);
  const paused=makeFacility('kiln',-2,-2,0);
  for(const kiln of [ruined,paused]) {
    kiln.enabled=false;
    kiln.input.wood=64;
    kiln.job={recipeId:'charcoal',left:48,duration:160};
  }
  save.facilities=[ruined,paused];
  save.defense!.health[ruined.id]=0;
  await openSite(page,save);
  const bounds=(await page.locator('.survey-canvas').boundingBox())!;
  const tile=Math.max(bounds.width/32,bounds.height/22);
  const pointAt=(x:number)=>page.mouse.move(bounds.x+bounds.width/2+x*tile,bounds.y+bounds.height/2-2*tile);
  await pointAt(1);
  await page.keyboard.press('f');
  const kiln=page.getByRole('dialog',{name:'炭化炉'});
  await expect(kiln.getByText('耐久',{exact:false})).toHaveCount(0);
  await expect(kiln.getByRole('button',{name:'取出木炭'})).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-kiln-no-durability.png'});
  await page.keyboard.press('Escape');
  await pointAt(-2);
  await page.keyboard.press('f');
  await expect(kiln.getByLabel('设备状态')).toHaveText('暂停');
  await kiln.getByRole('button',{name:'继续生产'}).click();
  await expect(kiln.getByRole('button',{name:'取出木炭'})).toBeVisible();
});
