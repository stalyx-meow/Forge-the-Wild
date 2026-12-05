import { WebSocketServer, WebSocket } from 'ws';
import { TICK_RATE, VERSION } from '@ie/protocol';
import { createMultiplayerSimulation, Simulation, WORLD_GENERATOR_VERSION } from '@ie/simulation';
import { readAccounts, readContentHash, sequence } from './accounts.ts';
import type { Account } from './accounts.ts';
import { openCheckpoints } from './checkpoints.ts';
import { Authority, parseControl } from './authority.ts';

const accounts = readAccounts(process.env.IE_ACCOUNTS ?? '[]');
const contentHash = readContentHash();
const seed = Number(process.env.IE_WORLD_SEED ?? '285');
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Invalid IE_WORLD_SEED');
const authority = accounts.size
  ? new Authority(createMultiplayerSimulation(seed,{keepInventory:process.env.IE_KEEP_INVENTORY==='1',waves:process.env.IE_WAVES!=='0',
    waveInterval:process.env.IE_WAVE_TICKS?Number(process.env.IE_WAVE_TICKS):undefined}), process.env.IE_RUN_WHEN_EMPTY === '1')
  : undefined;

const checkpoints=authority&&process.env.IE_SAVE_FILE?openCheckpoints(process.env.IE_SAVE_FILE):undefined;
const checkpoint=checkpoints?.load();
if(authority&&checkpoint) authority.restore(checkpoint);
const preview = new Simulation();
const server = new WebSocketServer({host:'127.0.0.1',port:Number(process.env.PORT ?? 8080),maxPayload:4*1024*1024});
interface Connection {
  peer: WebSocket;
  account?: Account;
  seq: number;
}
const connected = new Map<string,Connection>();
const send = (peer: WebSocket, message: unknown) => {
  if (peer.readyState !== WebSocket.OPEN) return;
  if (peer.bufferedAmount >= 256 * 1024) {
    peer.close(1013, 'Reconnect to resync');
    return;
  }
  peer.send(JSON.stringify(message));
};
const sendOrdered = (connection:Connection,message:object) =>
  send(connection.peer, {...message,seq:connection.seq++});

function reject(connection:Connection,requestId:string,code:'INVALID'|'NO_PERMISSION'|'CONFLICT') {
  sendOrdered(connection, {v:VERSION,type:'reject',requestId,code,tick:authority?.tick ?? preview.snapshotTick});
}

function sendSnapshot(connection:Connection, world:ReturnType<Authority['publicWorld']>, requestId?:string) {
  const snapshot = authority!.privateSnapshot(connection.account!);
  sendOrdered(connection, {v:VERSION,type:'snapshot',tick:authority!.tick,requestId,world,snapshot,teamId:connection.account?.teamId});
}

function handleMessage(connection:Connection,value:unknown) {
  const control = parseControl(value);
  if (control?.type === 'hello') {
    const {requestId,payload} = control;
    if (connection.account || Object.keys(payload).length !== 2 || typeof payload.token !== 'string' ||
        typeof payload.contentHash !== 'string') {
      reject(connection,requestId,'INVALID');
      return;
    }
    const account = accounts.authenticate(payload.token);
    if (!account || !authority) {
      reject(connection,requestId,'NO_PERMISSION');
      return;
    }
    if (payload.contentHash !== contentHash) {
      reject(connection,requestId,'CONFLICT');
      return;
    }
    const existing = connected.get(account.playerId);
    if (existing) {
      authority.disconnect(account);
      existing.peer.close(1008,'Session resumed on another connection');
    }
    connection.account = account;
    connected.set(account.playerId,connection);
    const nextSeq = authority.join(account);
    sendOrdered(connection, {v:VERSION,type:'welcome',requestId,tick:authority.tick,
      playerId:account.playerId,teamId:account.teamId,role:account.role,nextSeq,
      config:{seed,worldVersion:WORLD_GENERATOR_VERSION,tickRate:TICK_RATE,snapshotRate:TICK_RATE/2,contentHash}});
    sendSnapshot(connection,authority.publicWorld());
    return;
  }
  const {peer,account} = connection;
  if (!account || !authority) {
    send(peer,preview.dispatch('visitor',value));
    return;
  }
  if (connected.get(account.playerId) !== connection) return;
  if (control?.type === 'resync') {
    if (Object.keys(control.payload).length !== 1 || !sequence(control.payload.lastTick)) {
      reject(connection,control.requestId,'INVALID');
      return;
    }
    sendSnapshot(connection,authority.publicWorld(),control.requestId);
    return;
  }
  if (control?.type === 'ping' && Object.keys(control.payload).length === 0) {
    sendOrdered(connection,{v:VERSION,type:'pong',requestId:control.requestId,tick:authority.tick});
    return;
  }
  const response = authority.submit(account,value);
  if (response) sendOrdered(connection,response);
}

const connections = new Set<Connection>();
server.on('connection', peer => {
  const connection:Connection = {peer,seq:0};
  connections.add(connection);
  send(peer, {v:VERSION,type:'welcome',playerId:'visitor',tick:preview.snapshotTick});
  let windowStarted = performance.now();
  let requests = 0;
  peer.on('message', (raw, binary) => {
    const now = performance.now();
    if (now - windowStarted >= 1000) {
      requests = 0;
      windowStarted = now;
    }
    if (++requests > 30) return peer.close(1008, 'Rate limit');
    if (binary) return peer.close(1003, 'JSON only');
    let value: unknown;
    try { value = JSON.parse(raw.toString()); }
    catch {
      reject(connection,'','INVALID');
      return;
    }
    handleMessage(connection,value);
  });
  peer.on('error', () => peer.terminate());
  peer.on('close', () => {
    connections.delete(connection);
    const {account} = connection;
    if (account && connected.get(account.playerId) === connection) {
      connected.delete(account.playerId);
      authority?.disconnect(account);
    }
  });
});

let lastCheckpointTick=-1;
let lastPublished = -1;
const timer = setInterval(() => {
  preview.step();
  if (preview.snapshotTick % 2 === 0) {
    const visitors = [...connections].filter(connection=>!connection.account);
    if (visitors.length) {
      const snapshot = {v:VERSION,type:'snapshot',snapshot:preview.snapshot()};
      for (const visitor of visitors) send(visitor.peer,snapshot);
    }
  }
  if (!authority) return;
  authority.advance((playerId,response) => {
    const connection = connected.get(playerId);
    if (connection) sendOrdered(connection,response);
  });
  if(checkpoints && authority.tick%100===0 && authority.tick!==lastCheckpointTick) {
    checkpoints.commit(authority.checkpoint());lastCheckpointTick=authority.tick;
  }
  if (authority.tick % 2 !== 0 || authority.tick === lastPublished || !connected.size) return;
  lastPublished = authority.tick;
  if(process.env.IE_PROFILE==='1'&&authority.tick%20===0) console.log(JSON.stringify({rss:process.memoryUsage().rss,tick:authority.tick}));
  const world = authority.publicWorld();
  for (const connection of connected.values()) sendSnapshot(connection,world);
}, 1000 / TICK_RATE);

server.on('close', () => clearInterval(timer));
server.on('listening', () => {
  const address = server.address();
  if (address && typeof address !== 'string') console.log(`Forge the Wild preview listening on ws://127.0.0.1:${address.port}`);
});

function shutdown() {
  if(checkpoints&&authority) {
    checkpoints.commit(authority.checkpoint());checkpoints.close();
  }
  for(const peer of server.clients) peer.terminate();
  server.close(()=>process.exit(0));
}
process.once('SIGTERM',shutdown);
process.once('SIGINT',shutdown);
