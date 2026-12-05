import { Simulation } from '@ie/simulation';
import { parseCommand, parseMovementInput, TICK_RATE } from '@ie/protocol';
import { createWorld } from '@ie/world';
import { commitExpedition, loadExpedition, openExpeditions } from './expedition-storage.js';

let simulation:Simulation|undefined;
let db:IDBDatabase|undefined;
let revision=0;
let initializing=false;
let publishedResources=-1;
let lastSaved='';
let worldVersion=3;
let writing=0;
let failed=false;
let writes=Promise.resolve(true);

function fingerprint() {
  const snapshot=simulation?.snapshot();
  return snapshot?.player?`${snapshot.player.x},${snapshot.player.y},${snapshot.player.facingX},${snapshot.player.facingY},${simulation!.resourceRevision},${simulation!.pickupRevision}`:'';
}

function checkpoint(force=false):Promise<boolean> {
  if(!db || !simulation || failed) return Promise.resolve(false);
  const position=fingerprint();
  if(!force && !writing && lastSaved===position && revision>0) return Promise.resolve(true);
  const state=simulation.expeditionSave();
  writing++;
  postMessage({type:'save',state:'saving'});
  const write=writes.then(async()=>{
    if(failed) return false;
    try {
      revision=await commitExpedition(db!,revision,state);
      lastSaved=position;
      return true;
    } catch(error) {
      failed=true;
      postMessage({type:'save',state:error instanceof Error && error.message==='SAVE_CONFLICT'?'conflict':'error'});
      return false;
    }
  }).finally(()=>{
    writing--;
    if(!writing&&!failed) postMessage({type:'save',state:'saved'});
  });
  writes=write;
  return write;
}

function publish() {
  if(!simulation) return;
  const state=simulation.snapshot();
  const {tick,player,inventory}=state;
  const changed=publishedResources!==simulation.resourceRevision;
  if(changed) publishedResources=simulation.resourceRevision;
  postMessage({type:'player',tick,player,inventory,state,worldVersion,...(changed?{deposits:simulation.resourceChanges()}: {})});
}

async function start(seed:number) {
  try {
    db=await openExpeditions();
    const stored=await loadExpedition(db,seed);
    const version=stored?.state && typeof stored.state==='object' ? Reflect.get(stored.state,'worldVersion') : undefined;
    const world=createWorld(seed,typeof version==='number'?version:undefined);
    worldVersion=world.version;
    const restored=new Simulation(world,undefined,{primitive:true});
    if(stored) {
      restored.restoreExpedition(stored.state);
      revision=stored.revision;
    }
    simulation=restored;
    lastSaved=fingerprint();
    postMessage({type:'save',state:stored?'saved':'ready'});
    publish();
    if(stored?.state && typeof stored.state==='object' && Reflect.get(stored.state,'format')===1) void checkpoint(true);
  } catch {
    failed=true;
    postMessage({type:'loadError'});
    db?.close();
  }
}

addEventListener('message',({data}:MessageEvent<unknown>)=>{
  if(!initializing && typeof data==='number') {
    initializing=true;
    void start(data);
    return;
  }
  if(!simulation) return;
  if(data==='checkpoint' || data==='exit') {
    void checkpoint(true).then(ok=>postMessage({type:'checkpoint',exit:data==='exit',ok}));
    return;
  }
  const movement=parseMovementInput(data);
  if(movement) {
    simulation.dispatch('operator',movement);
    if(!movement.payload.x && !movement.payload.y && fingerprint()!==lastSaved && !writing) void checkpoint();
    return;
  }
  const command=parseCommand(data);
  if(!command) return;
  if(failed) {
    postMessage({type:'gather',code:'SAVE_FAILED'});
    return;
  }
  const reply=simulation.dispatch('operator',command);
  if(reply.type==='reject') {
    postMessage({type:'gather',code:reply.code});
    return;
  }
  publish();
  void checkpoint(true).then(ok=>postMessage({type:'gather',code:ok?'OK':'SAVE_FAILED'}));
});

setInterval(()=>{
  if(!simulation) return;
  simulation.step();
  if(simulation.snapshotTick%2===0) publish();
  if(!writing && !failed && simulation.snapshotTick%10===0 && fingerprint()!==lastSaved) void checkpoint();
  else if(!writing && !failed && revision>0 && simulation.snapshotTick%(TICK_RATE*5)===0) void checkpoint(true);
},1000/TICK_RATE);
