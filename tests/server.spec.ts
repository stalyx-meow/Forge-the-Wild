import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

test('Node transport publishes snapshots and blocks visitor writes', async () => {
  const server = spawn(process.execPath, ['apps/server/src/index.ts'], {
    env:{...process.env,PORT:'0'}, stdio:['ignore','pipe','pipe'],
  });
  const lines = createInterface({input:server.stdout});
  let client: WebSocket | undefined;
  try {
    const [address] = await once(lines,'line',{signal:AbortSignal.timeout(4000)});
    const match = String(address).match(/ws:\/\/127\.0\.0\.1:(\d+)$/);
    if (!match) throw new Error(`Cannot read preview server port from ${address}`);
    client = new WebSocket(`ws://127.0.0.1:${match[1]}`);
    const socket = client;
    const messages: {type:string;requestId?:string;code?:string;snapshot?:{inventory:Record<string,number>}}[] = [];
    socket.addEventListener('message', event=>messages.push(JSON.parse(event.data)));
    await once(socket,'open',{signal:AbortSignal.timeout(4000)});
    await expect.poll(()=>messages.find(message=>message.type==='welcome')).toMatchObject({playerId:'visitor'});
    socket.send(JSON.stringify({v:1,type:'command',seq:0,requestId:'ws-check',payload:{action:'craft',recipeId:'planks',amount:1}}));
    await expect.poll(()=>messages.find(message=>message.type==='reject')).toMatchObject({requestId:'ws-check',code:'NO_PERMISSION'});
    socket.send(JSON.stringify({v:1,type:'input',seq:1,payload:{x:1,y:0,sprint:true}}));
    await expect.poll(()=>messages.find(message=>message.type==='reject' && message.requestId==='')).toMatchObject({code:'NO_PERMISSION'});
    await expect.poll(()=>messages.find(message=>message.type==='snapshot')).toMatchObject({snapshot:{inventory:{wood:48,plank:12}}});
  } finally {
    client?.close();
    lines.close();
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server,'exit');
      server.kill();
      await exited;
    }
  }
});
