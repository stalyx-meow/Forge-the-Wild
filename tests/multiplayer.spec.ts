import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test } from '@playwright/test';

const accounts = [
  { playerId:'alice', teamId:'north', role:'owner', token:'a'.repeat(48) },
  { playerId:'bob', teamId:'south', role:'owner', token:'b'.repeat(48) },
  { playerId:'eve', teamId:'south', role:'visitor', token:'c'.repeat(48) },
  { playerId:'sam', teamId:'north', role:'member', token:'d'.repeat(48) },
];
const hash = createHash('sha256');
for (const file of ['items', 'machines', 'recipes']) hash.update(readFileSync(new URL(`../content/${file}.json`, import.meta.url)));
const contentHash = hash.digest('hex');

interface Frame {
  type:string;
  playerId?:string;
  tick:number;
  seq?:number;
  code?:string;
  requestId?:string;
  nextSeq?:number;
  snapshot?:{inventory?:Record<string,number>;facilities?:{id:string}[]};
  world?:{players:Record<string,{x:number;y:number}>;territories:unknown[];facilities:{id:string;teamId:string}[]};
}

async function open(address:string) {
  const socket = new WebSocket(address);
  const frames:Frame[] = [];
  socket.addEventListener('message', event => frames.push(JSON.parse(event.data)));
  await once(socket, 'open', {signal:AbortSignal.timeout(2500)});
  const send = (type:string, seq:number, requestId:string, payload:unknown) =>
    socket.send(JSON.stringify({v:1,type,seq,requestId,payload}));
  async function find(predicate:(frame:Frame)=>boolean, timeout=2500) {
    await expect.poll(() => frames.some(predicate), {timeout,intervals:[15]}).toBe(true);
    return frames.find(predicate)!;
  }
  return {socket,frames,send,find};
}

test('two authenticated players share ordered world snapshots and reconnect without duplicating commands', async () => {
  const child = spawn(process.execPath, ['apps/server/src/index.ts'], {
    env:{...process.env, PORT:'0', IE_ACCOUNTS:JSON.stringify(accounts)}, stdio:['ignore','pipe','pipe'],
  });
  const lines = createInterface({input:child.stdout});
  const clients:WebSocket[] = [];
  let stderr = '';
  child.stderr.on('data', data => { stderr += String(data); });
  try {
    const [line] = await Promise.race([
      once(lines,'line',{signal:AbortSignal.timeout(2500)}),
      once(child,'exit').then(() => { throw new Error(stderr); }),
    ]);
    const address = String(line).match(/ws:\/\/127\.0\.0\.1:\d+$/)?.[0];
    if (!address) throw new Error(`Missing listening address: ${line}`);
    async function connect() {
      const peer=await open(address!);
      clients.push(peer.socket);
      return peer;
    }
    async function join(account:typeof accounts[number]) {
      const peer=await connect();
      peer.send('hello',0,'hello',{token:account.token,contentHash});
      const welcome=await peer.find(frame=>frame.type==='welcome' && frame.playerId===account.playerId);
      return {peer,welcome};
    }
    const guest=await connect();
    guest.send('hello',0,'bad-token',{token:'z'.repeat(48),contentHash});
    expect(await guest.find(frame=>frame.requestId==='bad-token')).toMatchObject({type:'reject',code:'NO_PERMISSION'});
    guest.send('hello',0,'bad-version',{token:accounts[0].token,contentHash:'0'.repeat(64)});
    expect(await guest.find(frame=>frame.requestId==='bad-version')).toMatchObject({type:'reject',code:'CONFLICT'});

    const {peer:alice}=await join(accounts[0]);
    const {peer:bob}=await join(accounts[1]);
    const {peer:eve}=await join(accounts[2]);
    const {peer:sam}=await join(accounts[3]);
    const claim={action:'claim',x:0,y:0};
    alice.send('command',0,'claim',claim);
    const first=await alice.find(frame=>frame.requestId==='claim');
    expect(first).toMatchObject({type:'ack'});
    bob.send('command',0,'overlap',claim);
    expect(await bob.find(frame=>frame.requestId==='overlap')).toMatchObject({type:'reject',code:'CONFLICT'});
    eve.send('command',0,'visitor-write',{action:'craft',recipeId:'planks',amount:1});
    expect(await eve.find(frame=>frame.requestId==='visitor-write')).toMatchObject({type:'reject',code:'NO_PERMISSION'});
    sam.send('command',0,'member-build',{action:'place',kind:'kiln',x:1,y:0,rotation:0});
    expect(await sam.find(frame=>frame.requestId==='member-build')).toMatchObject({type:'reject',code:'NO_PERMISSION'});
    bob.send('command',1,'foreign-build',{action:'place',kind:'kiln',x:1,y:0,rotation:0});
    expect(await bob.find(frame=>frame.requestId==='foreign-build')).toMatchObject({type:'reject',code:'NO_PERMISSION'});

    alice.send('command',1,'craft',{action:'craft',recipeId:'planks',amount:1});
    const crafted=await alice.find(frame=>frame.requestId==='craft');
    expect(crafted.type).toBe('ack');
    const changed=await alice.find(frame=>frame.type==='snapshot' && frame.tick>crafted.tick && (frame.snapshot?.inventory?.wood??48)<48);
    const other=await bob.find(frame=>frame.type==='snapshot' && frame.tick===changed.tick);
    expect(changed.world).toEqual(other.world);
    expect(other.snapshot?.inventory?.wood).toBe(48);

    alice.socket.close();
    await once(alice.socket,'close',{signal:AbortSignal.timeout(2500)});
    const {peer:resumed,welcome}=await join(accounts[0]);
    expect(welcome.nextSeq).toBe(2);
    resumed.send('command',1,'craft',{action:'craft',recipeId:'planks',amount:1});
    expect(await resumed.find(frame=>frame.requestId==='craft')).toMatchObject({type:'ack',tick:crafted.tick});
    resumed.send('command',2,'craft',{action:'craft',recipeId:'planks',amount:2});
    expect(await resumed.find(frame=>frame.requestId==='craft' && frame.code==='CONFLICT')).toMatchObject({type:'reject'});
    resumed.send('command',1,'old',{action:'craft',recipeId:'planks',amount:1});
    expect(await resumed.find(frame=>frame.requestId==='old')).toMatchObject({type:'reject',code:'STALE'});
    resumed.send('resync',0,'resync',{lastTick:0});
    const resynced=await resumed.find(frame=>frame.type==='snapshot'&&frame.requestId==='resync');
    expect(resynced.snapshot?.inventory?.wood).toBe(changed.snapshot?.inventory?.wood);
    resumed.send('command',2,'workbench',{action:'craft',recipeId:'build_workbench',amount:1});
    expect(await resumed.find(frame=>frame.requestId==='workbench')).toMatchObject({type:'ack'});
    await resumed.find(frame=>frame.snapshot?.inventory?.workbench===1,5500);
    resumed.send('command',3,'place',{action:'place',kind:'workbench',x:1,y:0,rotation:0});
    expect(await resumed.find(frame=>frame.requestId==='place')).toMatchObject({type:'ack'});
    const placed=await bob.find(frame=>frame.world?.facilities.some(facility=>facility.id==='1,0')??false);
    expect(placed.world?.facilities).toContainEqual(expect.objectContaining({id:'1,0',teamId:'north'}));
    expect(placed.snapshot?.facilities).toEqual([]);
    bob.send('command',2,'foreign-stock',{action:'withdraw',entityId:'1,0',itemId:'wood',amount:1});
    expect(await bob.find(frame=>frame.requestId==='foreign-stock')).toMatchObject({type:'reject',code:'NO_PERMISSION'});
    resumed.socket.send(JSON.stringify({v:1,type:'input',seq:4,payload:{x:-1,y:0,sprint:false}}));
    const moved=await resumed.find(frame=>frame.type==='snapshot' && (frame.world?.players.alice?.x??512)<512);
    expect(moved.world?.players.bob?.x).toBe(512);
    resumed.send('command',5,'invite',{action:'teamInvite',playerId:'bob',role:'builder'});
    expect(await resumed.find(frame=>frame.requestId==='invite')).toMatchObject({type:'ack'});
    bob.send('command',3,'accept',{action:'teamAccept',teamId:'north'});
    expect(await bob.find(frame=>frame.requestId==='accept')).toMatchObject({type:'ack'});
    await bob.find(frame=>frame.snapshot?.facilities?.some(facility=>facility.id==='1,0')??false);
    const sequences=resumed.frames.flatMap(frame=>frame.seq===undefined?[]:[frame.seq]);
    expect(sequences).toEqual([...new Set(sequences)].sort((a,b)=>a-b));
  } finally {
    for (const peer of clients) peer.close();
    lines.close();
    if (child.exitCode === null && child.signalCode === null) {
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
  }
});

test('browser client joins the configured server and observes its authoritative movement',async ({page})=>{
  const child=spawn(process.execPath,['apps/server/src/index.ts'],{
    env:{...process.env,PORT:'0',IE_ACCOUNTS:JSON.stringify(accounts)},stdio:['ignore','pipe','pipe'],
  });
  const lines=createInterface({input:child.stdout});
  try {
    const [line]=await once(lines,'line',{signal:AbortSignal.timeout(5000)});
    const address=String(line).match(/ws:\/\/127\.0\.0\.1:\d+$/)?.[0];
    expect(address).toBeTruthy();
    await page.goto('/?world=285');
    await page.getByRole('button',{name:'世界',exact:true}).click();
    await page.getByText('多人连接',{exact:true}).click();
    await page.getByLabel('多人服务器').fill(address!);
    await page.getByLabel('访问令牌').fill(accounts[0].token);
    await page.getByRole('button',{name:'连接工区'}).click();
    await expect(page.getByLabel('角色地块')).toHaveText('0, 0');
    await expect(page.getByLabel('存档状态')).toHaveText('服务端权威');
    await page.keyboard.down('KeyA');
    await expect(page.getByLabel('角色地块')).toHaveText(/^-[1-9]\d*, 0$/);
    await page.keyboard.up('KeyA');
    await page.getByRole('button',{name:'返回勘测'}).click();
    await expect(page.getByLabel('角色地块')).toHaveCount(0);
  } finally {
    lines.close();
    if(child.exitCode===null&&child.signalCode===null) {
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
  }
});

test('SQLite checkpoint preserves the authoritative account after a server restart',async ()=>{
  const root=mkdtempSync(join(tmpdir(),'ie-checkpoint-'));
  let child:ReturnType<typeof spawn>|undefined;
  let socket:WebSocket|undefined;
  async function start() {
    const processHandle=spawn(process.execPath,['apps/server/src/index.ts'],{
      env:{...process.env,PORT:'0',IE_ACCOUNTS:JSON.stringify(accounts),IE_SAVE_FILE:join(root,'world.sqlite')},stdio:['ignore','pipe','pipe'],
    });
    child=processHandle;
    const lines=createInterface({input:processHandle.stdout});
    const [line]=await once(lines,'line',{signal:AbortSignal.timeout(5000)});
    lines.close();
    const address=String(line).match(/ws:\/\/127\.0\.0\.1:\d+$/)?.[0];
    const client=await open(address!);
    socket=client.socket;
    client.send('hello',0,'join',{token:accounts[0].token,contentHash});
    return client;
  }
  async function stop() {
    const processHandle=child;
    socket?.close();
    if(processHandle && processHandle.exitCode===null&&processHandle.signalCode===null) {
      const exited=once(processHandle,'exit');
      processHandle.kill('SIGTERM');
      await exited;
    }
    child=undefined;
  }
  try {
    const first=await start();
    await first.find(frame=>frame.playerId==='alice');
    first.send('command',0,'unique-work',{action:'craft',recipeId:'planks',amount:1});
    const original=await first.find(frame=>frame.requestId==='unique-work');
    expect(original.type).toBe('ack');
    await stop();
    const restored=await start();
    const welcome=await restored.find(frame=>frame.playerId==='alice');
    expect(welcome.nextSeq).toBe(1);
    restored.send('command',0,'unique-work',{action:'craft',recipeId:'planks',amount:1});
    expect(await restored.find(frame=>frame.requestId==='unique-work')).toMatchObject({type:'ack',tick:original.tick});
    expect(await restored.find(frame=>frame.snapshot?.inventory?.wood===47)).toBeTruthy();
  } finally {
    await stop();
    rmSync(root,{recursive:true,force:true});
  }
});
