import { expect, test } from '@playwright/test';

test('opens the real world from the home page and switches compact toolbar categories',async ({page})=>{
  await page.goto('/');
  await expect(page).toHaveTitle('Forge the Wild');
  await expect(page.getByRole('heading',{name:'Forge the Wild'})).toBeVisible();
  await expect(page.getByText('河谷试验场')).toHaveCount(0);
  const toolbar=page.getByRole('navigation',{name:'工区工具'});
  const controls=page.getByRole('complementary',{name:'勘测控制'});
  await toolbar.getByRole('button',{name:'世界',exact:true}).click();
  await expect(controls.getByLabel('世界种子')).toBeVisible();
  await toolbar.getByRole('button',{name:'地块',exact:true}).click();
  await expect(controls.getByLabel('世界种子')).toBeHidden();
  await expect(controls.getByLabel('所选坐标')).toBeVisible();
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(controls.getByLabel('角色地块')).toHaveText('0, 0');
  await expect(controls.getByLabel('所选坐标')).toBeVisible();
  await toolbar.getByRole('button',{name:'角色',exact:true}).click();
  await expect(controls.getByLabel('角色地块')).toBeVisible();
  await toolbar.getByRole('button',{name:'建造',exact:true}).click();
  await expect(controls.getByLabel('待放置设备')).toBeVisible();
  await expect(controls.getByLabel('待放置设备')).toBeDisabled();
  await expect(controls.getByLabel('角色地块')).toBeHidden();
  await toolbar.getByRole('button',{name:'建造',exact:true}).click();
  await expect(controls).toBeHidden();
  await page.getByRole('button',{name:'返回勘测'}).click();
  await expect(page.getByRole('button',{name:'进入世界'})).toBeVisible();
  await expect(controls.getByLabel('世界种子')).toBeVisible();
});

test('Escape closes the open game window even when focus falls back to the page',async ({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  await bag.getByRole('searchbox',{name:'搜索配方'}).focus();
  await page.keyboard.press('Escape');
  await expect(bag).toBeHidden();
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(bag).toBeVisible();
  await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement) document.activeElement.blur();});
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bag).toBeHidden();
  await expect(page.getByRole('region',{name:'工区地图'})).toBeFocused();
});

test('inventory split, filter states, and window layout persist during a reload', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  const inventory = page.getByRole('dialog',{name:'背包与制造'});
  await inventory.getByRole('checkbox',{name:'移动一半物品'}).check();
  await inventory.getByRole('button',{name:'木材，48'}).click();
  await inventory.getByRole('button',{name:'空物品格 9'}).click();
  await expect(inventory.getByRole('button',{name:'木材，24'})).toHaveCount(2);
  const search = inventory.getByRole('searchbox',{name:'搜索配方'});
  await search.fill('用于验证视觉空状态的超长中文配方名称用于验证搜索字段');
  await expect(inventory.getByText('没有符合条件的配方。')).toBeVisible();
  await search.fill('矿场');
  await expect(inventory.getByRole('button',{name:'材料不足'})).toBeDisabled();
  const title = inventory.getByRole('heading',{name:'背包与制造'});
  const before = await title.boundingBox();
  if (!before) throw new Error('Expected a visible window title');
  await page.mouse.move(before.x+50,before.y+5);
  await page.mouse.down();
  await page.mouse.move(before.x+104,before.y+32);
  await page.mouse.up();
  const moved = await title.boundingBox();
  expect(moved?.x).toBeGreaterThan(before.x+30);
  await page.reload();
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(title).toBeVisible();
  expect((await title.boundingBox())?.x).toBeCloseTo(moved!.x);
});

for (const [width,height] of [[1280,720],[1920,1080],[2560,1440],[3440,1440]]) {
  test(`chunk survey at ${width}x${height}`, async ({page}) => {
    const errors: string[] = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.setViewportSize({width,height});
    await page.goto('/?world=285');
    await expect(page.getByRole('heading',{name:'Forge the Wild'})).toBeVisible();
    const map = page.locator('.survey-canvas canvas');
    await expect(map).toBeVisible();
    await expect(page.getByLabel('当前区块范围')).toHaveText('X −1…0 / Y −1…0');
    await page.getByRole('button',{name:'世界',exact:true}).click();
    await page.screenshot({path:`artifacts/screenshots/${width}x${height}-world-survey.png`});
    await page.getByRole('button',{name:'向东一块'}).click();
    await expect(page.getByLabel('当前区块范围')).toHaveText('X 0…1 / Y −1…0');
    await page.getByRole('button',{name:'返回出生点'}).click();
    await expect(page.getByLabel('当前区块范围')).toHaveText('X −1…0 / Y −1…0');
    await page.getByLabel('世界种子').fill('7341');
    await page.getByRole('button',{name:'应用种子'}).click();
    await expect(page).toHaveURL(/world=7341/);
    await page.reload();
    await expect(page.getByLabel('世界种子')).toHaveValue('7341');
    await expect(page.locator('.survey-canvas canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('the expedition walks across a chunk seam and stops at the lake', async ({page})=>{
  await page.goto('/?world=285');
  await expect(page.locator('.survey-canvas canvas')).toBeVisible();
  await page.getByRole('button',{name:'进入世界'}).click();
  const tile=page.getByLabel('角色地块');
  await expect(tile).toHaveText('0, 0');
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyA');
  await expect(tile).toHaveText(/^-[1-9]\d*, 0$/);
  await expect(page.getByLabel('当前区块范围')).toHaveText('X −2…−1 / Y −1…0',{timeout:8000});
  await page.evaluate(()=>window.dispatchEvent(new FocusEvent('blur')));
  await expect(page.getByLabel('移动状态')).toHaveText('静止');
  await page.keyboard.up('KeyA');
  await page.keyboard.up('Shift');
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyD');
  await expect(page.getByLabel('移动状态')).toHaveText('受阻',{timeout:8000});
  await expect(tile).toHaveText('5, 0');
  await page.keyboard.up('KeyD');
  await page.keyboard.up('Shift');
  await expect(page.getByLabel('移动状态')).toHaveText('静止');
  await page.getByRole('button',{name:'世界',exact:true}).click();
  await page.getByLabel('世界种子').click();
  await page.keyboard.press('KeyA');
  await expect(tile).toHaveText('5, 0');
  await page.getByRole('button',{name:'返回勘测'}).click();
  await expect(tile).toHaveCount(0);
  await expect(page.getByRole('button',{name:'向东一块'})).toBeVisible();
});

for (const [width,height] of [[1280,720],[1920,1080],[2560,1440],[3440,1440]]) {
  test(`expedition at ${width}x${height}`, async ({page})=>{
    await page.setViewportSize({width,height});
    const errors:string[]=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto('/?world=285');
    await expect(page.locator('.survey-canvas canvas')).toBeVisible();
    await page.getByRole('button',{name:'进入世界'}).click();
    const tile=page.getByLabel('角色地块');
    await expect(tile).toHaveText('0, 0');
    await page.keyboard.down('KeyD');
    await expect(tile).toHaveText(/^[1-4], 0$/);
    await page.keyboard.up('KeyD');
    await expect(page.getByLabel('移动状态')).toHaveText('静止');
    await expect.poll(()=>page.locator('.survey-canvas').getAttribute('data-walking')).toBe('true');
    await expect(page.locator('.survey-canvas')).toHaveAttribute('data-atlas','ready');
    const map=await page.locator('.survey-canvas').boundingBox();
    const inspector=await page.getByRole('complementary',{name:'勘测控制'}).boundingBox();
    expect(map!.width).toBeGreaterThan(width*.95);
    expect(map!.height).toBeGreaterThan(height*.85);
    expect(inspector!.x).toBeGreaterThan(width*.65);
    expect(inspector!.y+inspector!.height).toBeLessThanOrEqual(height);
    await page.screenshot({path:`artifacts/screenshots/${width}x${height}-expedition.png`});
    expect(errors).toEqual([]);
  });
}

test('cross-chunk collection, position and depletion survive reload together',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?world=285');
  const map=page.locator('.survey-canvas');
  await expect(map.locator('canvas')).toBeVisible();
  await page.getByRole('button',{name:'进入世界'}).click();
  const standing=page.getByLabel('角色地块');
  await expect(standing).toHaveText('0, 0');
  for (const [code,destination] of [['KeyA','-7, 0'],['KeyS','-7, 3']]) {
    await standing.evaluate((node,{key,target})=>{
      const observer=new MutationObserver(()=>{
        if(node.textContent!==target) return;
        window.dispatchEvent(new KeyboardEvent('keyup',{code:key}));
        observer.disconnect();
      });
      observer.observe(node,{subtree:true,characterData:true,childList:true});
    },{key:code,target:destination});
    await page.keyboard.down(code);
    await expect(standing).toHaveText(destination);
    await page.keyboard.up(code);
  }
  await expect(page.getByLabel('移动状态')).toHaveText('静止');
  await expect(standing).toHaveText('-7, 3');
  const selectCurrentTile=()=>expect(async()=>{
    await map.click();
    await expect(page.getByLabel('所选坐标')).toHaveText('-7, 3',{timeout:250});
  }).toPass({timeout:2000});
  await selectCurrentTile();
  const verifyStone=async(count:number)=>{
    await page.getByRole('button',{name:'背包与制造'}).click();
    const inventory=page.getByRole('dialog',{name:'背包与制造'});
    await expect(inventory.getByRole('button',{name:`石头，${count}`})).toBeVisible();
    await inventory.getByRole('button',{name:'关闭窗口'}).click();
  };
  const deposit=page.getByLabel('所选资源');
  const original=Number((await deposit.innerText()).split('×')[1]);
  expect(original).toBeGreaterThan(4);
  const gather=page.getByRole('button',{name:'采集所选地块'});
  await expect(gather.locator('kbd')).toHaveText('F');
  await expect(gather).toHaveAttribute('aria-keyshortcuts','F');
  await expect(gather).toBeEnabled();
  await expect(page.getByRole('button',{name:'选中脚下'}).locator('kbd')).toHaveText('Home');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-gather-shortcuts.png'});
  await page.keyboard.press('f');
  await expect(page.getByRole('status').filter({hasText:'采集或操作完成，已保存'})).toBeVisible();
  await verifyStone(36);
  await selectCurrentTile();
  await expect(page.getByLabel('地面物资')).toHaveCount(0);
  await expect(deposit).toHaveText(`石头 × ${original-4}`);
  await page.screenshot({path:'artifacts/screenshots/1920x1080-collection-save.png'});
  await page.getByRole('button',{name:'角色',exact:true}).click();
  await page.getByRole('button',{name:'保存进度'}).click();
  await expect(page.getByLabel('存档状态')).toHaveText('已保存');
  await page.reload();
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(standing).toHaveText('-7, 3');
  await verifyStone(36);
  await expect(map).toHaveAttribute('data-walking','true');
  await selectCurrentTile();
  await expect(deposit).toHaveText(`石头 × ${original-4}`);
  await page.getByRole('button',{name:'返回勘测'}).click();
  await expect(standing).toHaveCount(0);
  await page.goto('/?world=7341');
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
  await verifyStone(32);
});

test('a stale expedition tab cannot overwrite a newer IndexedDB save',async ({page,context})=>{
  const second=await context.newPage();
  for (const tab of [page,second]) {
    await tab.goto('/?world=285');
    await tab.getByRole('button',{name:'进入世界'}).click();
    await expect(tab.getByLabel('角色地块')).toHaveText('0, 0');
    await tab.getByRole('button',{name:'角色',exact:true}).click();
  }
  await page.getByRole('button',{name:'保存进度'}).click();
  await expect(page.getByLabel('存档状态')).toHaveText('已保存');
  await second.getByRole('button',{name:'保存进度'}).click();
  await expect(second.getByLabel('存档状态')).toHaveText('存档已在其他标签页更新');
  await second.reload();
  await second.getByRole('button',{name:'进入世界'}).click();
  await expect(second.getByLabel('存档状态')).toHaveText('已保存');
});

test('primitive charcoal is crafted and collected from a placed kiln',async ({page})=>{
  test.setTimeout(45000);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?world=285');
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  await bag.getByRole('button',{name:'炭化炉 · 可制造'}).click();
  await bag.getByRole('button',{name:'开始制造'}).click();
  await expect(bag.getByRole('button',{name:'炭化炉，1'})).toBeVisible({timeout:12000});
  await bag.getByRole('button',{name:'关闭窗口'}).click();
  const map=page.locator('.survey-canvas');
  await expect(map).toHaveAttribute('data-walking','true');
  const bounds=(await map.boundingBox())!;
  await map.click({position:{x:bounds.width/2+Math.max(bounds.width/32,bounds.height/22),y:bounds.height/2}});
  await expect(page.getByLabel('所选坐标')).toHaveText('1, 0');
  await page.getByRole('button',{name:'建造',exact:true}).click();
  await expect(page.getByLabel('待放置设备').locator('option')).toHaveText(['炭化炉 · 1']);
  await page.screenshot({path:'artifacts/screenshots/1920x1080-backpack-build.png'});
  await page.getByRole('button',{name:'放置设备'}).click();
  await expect(page.getByRole('button',{name:'打开炭化炉'})).toBeEnabled();
  await page.keyboard.press('f');
  const kiln=page.getByRole('dialog',{name:'炭化炉'});
  await expect(kiln.getByLabel('设备状态')).toHaveText('缺料');
  await kiln.getByRole('button',{name:'停用'}).click();
  await kiln.getByRole('button',{name:'装入木材'}).click();
  await expect(kiln.getByLabel('设备状态')).toHaveText('暂停');
  await kiln.getByRole('button',{name:'启动'}).click();
  await expect(kiln.getByRole('button',{name:'取出木炭'})).toBeVisible({timeout:12000});
  await page.screenshot({path:'artifacts/screenshots/1920x1080-primitive-kiln.png'});
  await kiln.getByRole('button',{name:'取出木炭'}).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(bag.getByRole('button',{name:'木炭，1'})).toBeVisible();
});

test('browser migration backs up the old sparse save and preserves its generator version',async ({page})=>{
  await page.goto('/?world=285');
  await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const request=indexedDB.open('industrial-era-expeditions',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('worlds');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const write=db.transaction('worlds','readwrite');
      const slots=Array.from({length:24},(_,slot)=>slot===0?{id:'stone',amount:32}:null);
      write.objectStore('worlds').put({revision:1,state:{
        format:1,seed:285,worldVersion:1,tick:20,player:{x:512,y:512,facingX:0,facingY:1},slots,queue:[],production:[],
        enabled:{mine:true,furnace:true,generator:true,warehouse:true,kiln:true},deposits:[],
      }},285);
      write.oncomplete=()=>resolve();
      write.onabort=()=>reject(write.error);
    });
    db.close();
  });
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
  await page.getByRole('button',{name:'背包与制造'}).click();
  const inventory=page.getByRole('dialog',{name:'背包与制造'});
  await expect(inventory.getByRole('button',{name:'石头，32'})).toBeVisible();
  await inventory.getByRole('button',{name:'关闭窗口'}).click();
  await page.getByRole('button',{name:'世界',exact:true}).click();
  await expect(page.getByText('生成器 V1')).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const request=indexedDB.open('industrial-era-expeditions',2);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const read=(store:string)=>new Promise<{state:{format:number}}|undefined>((resolve,reject)=>{
      const request=db.transaction(store,'readonly').objectStore(store).get(285);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    try {
      const [current,backup]=await Promise.all([read('worlds'),read('previous-format')]);
      return [current?.state.format,backup?.state.format];
    } finally {db.close();}
  })).toEqual([2,1]);
});

test('integrated management panels and audio work in the expedition',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?world=285');
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
  await page.getByRole('button',{name:'音效'}).click();
  await expect(page.getByRole('button',{name:'音效'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'音效'}).click();
  const build=page.getByRole('button',{name:'建造',exact:true});
  await expect(build.locator('kbd')).toHaveText('B');
  await page.keyboard.press('b');
  await expect(build).toHaveAttribute('aria-pressed','true');
  const statsButton=page.getByRole('button',{name:'生产统计',exact:true});
  await expect(statsButton.locator('kbd')).toHaveText('P');
  await page.keyboard.press('p');
  await expect(page.getByRole('dialog',{name:'工区生产统计'})).toBeVisible();
  await page.keyboard.press('p');
  await page.keyboard.press('t');
  const panel=page.getByRole('dialog',{name:'工区管理'});
  await expect(panel.getByRole('button',{name:'铁路',exact:true}).locator('kbd')).toHaveText('T');
  await expect(panel.getByRole('button',{name:'铺设轨道'})).toBeDisabled();
  await page.keyboard.press('l');
  await expect(panel.getByRole('button',{name:'蓝图与机器人'}).locator('kbd')).toHaveText('L');
  await expect(panel.getByRole('button',{name:'蓝图与机器人'})).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('n');
  await expect(panel.getByRole('button',{name:'物流与电力'})).toHaveAttribute('aria-keyshortcuts','N E');
  await expect(panel.getByText('有效供电')).toBeVisible();
  await panel.getByRole('button',{name:'蓝图与机器人'}).click();
  await panel.getByRole('button',{name:'导出蓝图'}).click();
  await expect(panel.getByLabel('蓝图 JSON')).toHaveValue(/"version":1/);
  await panel.getByRole('button',{name:'贸易与外交'}).click();
  await expect(panel.getByText('队伍余额')).toBeVisible();
  await page.keyboard.press('e');
  await expect(panel.getByText('有效供电')).toBeVisible();
  await expect(page.locator('.survey-canvas')).toHaveAttribute('data-atlas','ready');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-integrated-management.png'});
  await panel.getByRole('button',{name:'蓝图与机器人'}).click();
  await panel.getByLabel('蓝图 JSON').focus();
  await expect(panel.getByRole('button',{name:'关闭窗口'}).locator('kbd')).toHaveText('Esc');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('t');
  await expect(panel.getByRole('button',{name:'铁路',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  const stats=await page.evaluate(async()=>{
    const deltas:number[]=[];
    let last=performance.now();
    for(let tick=0;tick<65;tick++) {
      const now=await new Promise<number>(resolve=>requestAnimationFrame(resolve));
      if(tick>=5) deltas.push(now-last);
      last=now;
    }
    deltas.sort((a,b)=>a-b);
    return {frames:deltas.length,p95Ms:deltas[Math.ceil(deltas.length*.95)-1]};
  });
  console.log('Chromium frame sampling',stats);
  expect(stats.frames).toBe(60);
});

test('hover and keyboard select outlined world tiles without switching panels',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/?world=285');
  await page.getByRole('button',{name:'进入世界'}).click();
  const map=page.locator('.survey-canvas');
  const outline=map.locator('.survey-tile-selection');
  await expect(map).toHaveAttribute('data-walking','true');
  const bounds=(await map.boundingBox())!;
  const tileSize=Math.max(bounds.width/32,bounds.height/22);
  const point={x:bounds.x+bounds.width/2+tileSize,y:bounds.y+bounds.height/2};
  await page.mouse.move(point.x,point.y);
  await expect(page.getByRole('button',{name:'地块',exact:true})).toHaveAttribute('aria-pressed','true');
  const selected=page.getByLabel('所选坐标');
  await expect(selected).toHaveText('1, 0');
  await expect(outline).toBeVisible();
  await expect.poll(async()=>{
    const frame=await outline.boundingBox();
    return !!frame&&frame.x<point.x&&frame.x+frame.width>point.x;
  }).toBe(true);
  const first=(await outline.boundingBox())!;
  await page.mouse.move(point.x-tileSize,point.y-tileSize);
  await expect(selected).toHaveText('0, -1');
  await page.mouse.move(point.x,point.y);
  await expect(selected).toHaveText('1, 0');
  await page.keyboard.press('ArrowDown');
  await expect(selected).toHaveText('1, 1');
  await expect.poll(async()=>(await outline.boundingBox())?.y??0).toBeGreaterThan(first.y+tileSize*.9);
  await page.keyboard.press('ArrowLeft');
  await expect(selected).toHaveText('0, 1');
  await page.keyboard.press('Home');
  await expect(selected).toHaveText('0, 0');
  await expect(outline).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.getByRole('button',{name:'建造',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'建造',exact:true})).toHaveAttribute('aria-pressed','false');
  await page.keyboard.press('ArrowRight');
  await expect(selected).toHaveText('1, 0');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-map-selection.png'});
  await page.getByRole('button',{name:'世界',exact:true}).click();
  const seed=page.getByLabel('世界种子');
  await seed.focus();
  await page.keyboard.press('ArrowRight');
  await expect(selected).toHaveText('1, 0');
});

test('compact toolbar wraps and keeps the playfield usable on a narrow screen',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
  const map=await page.locator('.survey-canvas').boundingBox();
  const toolbar=await page.getByRole('navigation',{name:'工区工具'}).boundingBox();
  const controls=await page.getByRole('complementary',{name:'勘测控制'}).boundingBox();
  expect(toolbar!.x+toolbar!.width).toBeLessThanOrEqual(390);
  expect(map!.width).toBe(390);
  expect(map!.y).toBeGreaterThanOrEqual(toolbar!.y+toolbar!.height);
  expect(controls!.y).toBeGreaterThan(map!.y+map!.height);
  await page.screenshot({path:'artifacts/screenshots/390x844-expedition-toolbar.png'});
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  await expect(bag.getByRole('group',{name:'手工配方'})).toBeVisible();
  const body=bag.locator('.ie-window-body');
  expect(await body.evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(await body.evaluate(node=>node.clientWidth));
  await page.screenshot({path:'artifacts/screenshots/390x844-workbench.png'});
});

test('workbench lists available and missing recipes and opens the hovered item recipe with R',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  const list=bag.getByRole('group',{name:'手工配方'});
  const planks=list.getByRole('button',{name:'木板 · 可制造'});
  const mine=list.getByRole('button',{name:'矿场 · 缺少材料'});
  await expect(planks).toBeVisible();
  await expect(mine).toBeEnabled();
  await expect(mine.locator('.item-art')).toHaveCSS('filter','grayscale(1)');
  await mine.click();
  await expect(bag.getByRole('button',{name:'材料不足'})).toBeDisabled();
  await expect(bag.getByText('缺 8')).toBeVisible();
  await mine.hover();
  const tip=page.getByRole('tooltip');
  await expect(tip.getByText('矿场',{exact:true})).toBeVisible();
  const mineDescription='开采占地内的矿脉，将矿石送入输出缓存。';
  await expect(tip.getByText(mineDescription,{exact:true})).toBeVisible();
  await expect(tip.getByText('查看配方')).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-workbench-tooltip.png'});
  await page.keyboard.press('r');
  const guide=bag.getByRole('region',{name:'物品配方'});
  await expect(guide.getByText(mineDescription,{exact:true})).toBeVisible();
  await expect(guide.getByRole('row',{name:/铁锭 × 8.*矿场 × 1/})).toBeVisible();
  await guide.getByRole('button',{name:'铁锭 × 8',exact:true}).click();
  await expect(guide.getByRole('heading',{name:'铁锭',exact:true})).toBeVisible();
  await expect(guide.getByRole('row',{name:/简易熔炉.*铁矿石 × 2.*木炭 × 1/})).toBeVisible();
  await guide.getByRole('button',{name:'木炭 × 1',exact:true}).hover();
  await page.keyboard.press('r');
  await expect(guide.getByRole('row',{name:/炭化炉.*木材 × 2.*木炭 × 1/})).toBeVisible();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-workbench-recipe.png'});
  await page.keyboard.press('Escape');
  await expect(guide.getByRole('heading',{name:'铁锭',exact:true})).toBeVisible();
  await guide.getByRole('navigation',{name:'配方路径'}).getByRole('button',{name:'矿场',exact:true}).click();
  await guide.getByRole('button',{name:'齿轮 × 2',exact:true}).click();
  await expect(guide.getByRole('row',{name:/工作台.*铁锭 × 2.*齿轮 × 1/})).toBeVisible();
  await expect(guide.getByRole('row',{name:/装配机.*钢板 × 2.*齿轮 × 1/})).toBeVisible();
  await guide.getByRole('button',{name:'上一步'}).click();
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);
  await expect(list).toBeVisible();
  await page.keyboard.press('/');
  await expect(bag.getByRole('searchbox',{name:'搜索配方'})).toBeFocused();
  await bag.getByRole('searchbox',{name:'搜索配方'}).fill('');
  await bag.getByRole('button',{name:'木材，48'}).focus();
  await page.keyboard.press('r');
  await expect(guide.getByText('可作为原料')).toBeVisible();
  await page.keyboard.press('Escape');
  await planks.click();
  await page.keyboard.press('Enter');
  await expect(bag.getByRole('button',{name:'木板，2'})).toBeVisible();
});


test('Q and Shift+Q discard one item and then the rest of the stack',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  await expect(bag.getByRole('button',{name:'丢弃 1 个'}).locator('kbd')).toHaveText('Q');
  await bag.getByRole('button',{name:'木材，48'}).focus();
  await page.keyboard.press('q');
  await expect(bag.getByRole('button',{name:'木材，47'})).toBeVisible();
  await page.keyboard.press('Shift+Q');
  await expect(bag.getByRole('button',{name:/^木材，/})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('地面物资')).toHaveText('木材 × 48');
  await page.screenshot({path:'artifacts/screenshots/1920x1080-ground-drop.png'});
  const standing=page.getByLabel('角色地块');
  await page.keyboard.down('KeyD');
  await expect(standing).toHaveText(/^[2-4], 0$/);
  await page.keyboard.up('KeyD');
  await expect(page.getByLabel('地面物资')).toHaveText('木材 × 48');
  // Let the discard cooldown elapse while the player remains out of pickup range.
  await page.waitForTimeout(2200);
  await expect(page.getByLabel('地面物资')).toHaveText('木材 × 48');
  await page.keyboard.down('KeyA');
  await expect(page.getByLabel('地面物资')).toHaveCount(0);
  await page.keyboard.up('KeyA');
  await page.getByRole('button',{name:'背包与制造'}).click();
  await expect(bag.getByRole('button',{name:'木材，48'})).toBeVisible();
});

test('a placed workbench opens crafting when the player points at it and presses F',async ({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/');
  await page.getByRole('button',{name:'进入世界'}).click();
  await page.getByRole('button',{name:'背包与制造'}).click();
  const bag=page.getByRole('dialog',{name:'背包与制造'});
  await bag.getByRole('searchbox',{name:'搜索配方'}).fill('工作台');
  await bag.getByRole('button',{name:'工作台 · 可制造'}).click();
  await bag.getByRole('button',{name:'开始制造'}).click();
  await expect(bag.getByRole('button',{name:'工作台，1'})).toBeVisible();
  await bag.getByRole('button',{name:'工作台，1'}).click();
  await bag.getByRole('button',{name:'用于建造'}).click();
  const map=page.locator('.survey-canvas');
  await expect(map).toHaveAttribute('data-walking','true');
  const bounds=(await map.boundingBox())!;
  await map.click({position:{x:bounds.width/2+Math.max(bounds.width/32,bounds.height/22),y:bounds.height/2}});
  await expect(page.getByLabel('待放置设备')).toHaveValue('workbench');
  await page.getByRole('button',{name:'放置设备'}).click();
  const open=page.getByRole('button',{name:'使用工作台'});
  await expect(open.locator('kbd')).toHaveText('F');
  await expect(open).toBeEnabled();
  await page.screenshot({path:'artifacts/screenshots/1920x1080-placed-workbench.png'});
  await page.keyboard.press('f');
  await expect(bag.getByRole('group',{name:'手工配方'})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'配置工作台物流'}).click();
  await expect(page.getByRole('dialog',{name:'工作台'}).getByRole('group',{name:'设备配方'})).toBeVisible();
});
