import { useEffect, useRef, useState } from 'react';
import { VERSION } from '@ie/protocol';
import type { Action, Command, MovementInput, MovementIntent } from '@ie/protocol';
import type { PlayerPosition, ResourceChange, Snapshot } from '@ie/simulation';

import { openRemote } from './remote-expedition.js';
import type { RemoteNotice,RemoteOptions } from './remote-expedition.js';

const movementKeys=new Set(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight']);
const isEditing=(target:EventTarget|null)=>target instanceof HTMLElement &&
  !!target.closest('input,textarea,select,[contenteditable="true"]');

type SaveStatus='ready'|'saving'|'saved'|'error'|'conflict'|'remote'|'connecting';
type Incoming=RemoteNotice
  | {type:'player';player:PlayerPosition;inventory:Record<string,number>;state:Snapshot;worldVersion:number;deposits?:ResourceChange[]}
  | {type:'save';state:SaveStatus}
  | {type:'loadError'}
  | {type:'gather';code:string}
  | {type:'checkpoint';exit:boolean;ok:boolean};

export function useExplorer(seed:number,active:boolean,onExit:()=>void,remote:RemoteOptions|null=null) {
  const [identity,setIdentity]=useState<{teamId:string;playerId:string;seed:number}|null>(null);
  const [peers,setPeers]=useState<Record<string,PlayerPosition>>({});
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [profile,setProfile]=useState<{seed:number;version:number}|null>(null);
  const [player,setPlayer]=useState<PlayerPosition|null>(null);
  const [failed,setFailed]=useState(false);
  const [deposits,setDeposits]=useState<{seed:number;changes:ResourceChange[]}|null>(null);
  const [inventory,setInventory]=useState<Record<string,number>>({});
  const [save,setSave]=useState<SaveStatus>('ready');
  const [notice,setNotice]=useState<string|null>(null);
  const commands=useRef<{send:(action:Action)=>void; save:()=>void; exit:()=>void}|null>(null);
  const exitRef=useRef(onExit);
  exitRef.current=onExit;

  useEffect(()=>{
    if(!active) return;
    let remoteSeed=seed;
    const worker=remote?openRemote(remote,receive):new Worker(new URL('./exploration.worker.ts',import.meta.url),{type:'module'});
    const held=new Set<string>();
    let seq=0;
    let pendingExit=false;
    const send=()=>{
      const x=(Number(held.has('KeyD'))-Number(held.has('KeyA'))) as MovementIntent['x'];
      const y=(Number(held.has('KeyS'))-Number(held.has('KeyW'))) as MovementIntent['y'];
      const message:MovementInput={v:VERSION,type:'input',seq:seq++,payload:{x,y,sprint:held.has('ShiftLeft')||held.has('ShiftRight')}};
      worker.postMessage(message);
    };
    const stop=()=>{
      if(!held.size) return;
      held.clear();
      send();
    };
    const down=(event:KeyboardEvent)=>{
      if(pendingExit || event.repeat || isEditing(event.target) || event.altKey || event.metaKey || event.ctrlKey || !movementKeys.has(event.code)) return;
      if(event.code.startsWith('Key')) event.preventDefault();
      if(held.has(event.code)) return;
      held.add(event.code);
      send();
    };
    const up=(event:KeyboardEvent)=>{
      if(held.delete(event.code)) send();
    };
    const focus=(event:FocusEvent)=>{if(isEditing(event.target)) stop();};
    const sessionId=crypto.randomUUID();
    commands.current={
      send:payload=>{
        if(pendingExit) return;
        const message:Command={v:VERSION,type:'command',seq,requestId:`${sessionId}-${seq++}`,payload};
        worker.postMessage(message);
      },
      save:()=>{if(!pendingExit) worker.postMessage('checkpoint');},
      exit:()=>{
        if(remote) {exitRef.current();return;}
        if(pendingExit) return;
        pendingExit=true;
        stop();
        worker.postMessage('exit');
      },
    };
    function receive(data:Incoming) {
      if(data.type==='remote') {
        remoteSeed=data.seed;
        setIdentity({teamId:data.teamId,playerId:data.playerId,seed:data.seed});
        return;
      }
      if(data.type==='player') {
        setPlayer(data.player);
        setSnapshot(data.state);
        setProfile(current=>current?.seed===remoteSeed&&current.version===data.worldVersion?current:{seed:remoteSeed,version:data.worldVersion});
        if('peers' in data) setPeers(data.peers);
        setInventory(data.inventory);
        if(data.deposits) setDeposits({seed:remoteSeed,changes:data.deposits});
      } else if(data.type==='save') setSave(data.state);
      else if(data.type==='loadError') setFailed(true);
      else if(data.type==='gather') setNotice(data.code);
      else if(data.type==='checkpoint' && data.exit) {
        if(data.ok) exitRef.current();
        else pendingExit=false;
      }
    }
    if(worker instanceof Worker) {
      worker.onmessage=({data}:MessageEvent<Incoming>)=>receive(data);
      worker.onerror=()=>setFailed(true);
      worker.postMessage(seed);
    }
    addEventListener('keydown',down);
    addEventListener('keyup',up);
    addEventListener('blur',stop);
    document.addEventListener('visibilitychange',stop);
    document.addEventListener('focusin',focus);
    return ()=>{
      commands.current=null;
      worker.terminate();
      removeEventListener('keydown',down);
      removeEventListener('keyup',up);
      removeEventListener('blur',stop);
      document.removeEventListener('visibilitychange',stop);
      document.removeEventListener('focusin',focus);
      setPlayer(null);
      setSnapshot(null);
      setIdentity(null);
      setPeers({});
      setFailed(false);
      setInventory({});
      setSave('ready');
      setNotice(null);
    };
  },[seed,active,remote]);

  return {player:active?player:null,failed,inventory,save,notice,snapshot,identity,peers,worldVersion:profile?.seed===(identity?.seed??seed)?profile.version:undefined,changes:deposits?.seed===(identity?.seed??seed)?deposits.changes:null,commands};
}
