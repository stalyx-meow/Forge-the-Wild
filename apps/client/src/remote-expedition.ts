import itemsText from '../../../content/items.json?raw';
import machinesText from '../../../content/machines.json?raw';
import recipesText from '../../../content/recipes.json?raw';
import { VERSION } from '@ie/protocol';
import type { Facility,PlayerPosition,ResourceChange,Snapshot } from '@ie/simulation';

export interface RemoteOptions {address:string;token:string}
export type RemoteNotice =
  | {type:'remote';teamId:string;playerId:string;seed:number}
  | {type:'player';state:Snapshot;player:PlayerPosition;inventory:Record<string,number>;deposits:ResourceChange[];worldVersion:number;peers:Record<string,PlayerPosition>}
  | {type:'save';state:'remote'|'connecting'}
  | {type:'gather';code:string}
  | {type:'loadError'};

interface RemoteFrame {
  type:string;requestId?:string;code?:string;nextSeq?:number;playerId?:string;teamId?:string;role?:string;seq?:number;
  config?:{seed:number;worldVersion?:number}; snapshot?:Snapshot;
  world?:{players:Record<string,PlayerPosition>;deposits:ResourceChange[];facilities:Partial<Facility>[]};
}

let contentHash:Promise<string>|undefined;
const getHash=()=>contentHash??=crypto.subtle.digest('SHA-256',new TextEncoder().encode(itemsText+machinesText+recipesText))
  .then(buffer=>[...new Uint8Array(buffer)].map(value=>value.toString(16).padStart(2,'0')).join(''));

function contentFits(items:Partial<Facility>[],privateFacilities:Facility[]=[]):Facility[] {
  const owned=new Map(privateFacilities.map(f=>[f.id,f]));
  return items.flatMap(f=>typeof f.id==='string'&&typeof f.kind==='string'&&typeof f.x==='number'&&typeof f.y==='number'
    ? [owned.get(f.id)??{id:f.id,kind:f.kind,x:f.x,y:f.y,rotation:f.rotation??0,enabled:f.enabled??false,teamId:f.teamId,
      input:{},output:{},recipeId:null,job:null}] : []);
}

export function openRemote(options:RemoteOptions,notify:(message:RemoteNotice)=>void) {
  let socket:WebSocket|undefined;
  let nextSeq=0,lastFrame=-1,closed=false,approved=false,retry=0,timer:number|undefined,worldVersion=3,currentPlayer='',currentTeam='',seed=285;

  const connect=async()=>{
    try {
      const hash=await getHash();
      if(closed) return;
      socket=new WebSocket(options.address);
      const connection=socket;
      approved=false;lastFrame=-1;
      connection.onopen=()=>connection.send(JSON.stringify({v:VERSION,type:'hello',seq:0,requestId:'join',payload:{
        token:options.token,contentHash:hash,
      }}));
      connection.onmessage=event=>{
        if(connection!==socket||closed) return;
        let frame:RemoteFrame;
        try {frame=JSON.parse(event.data);} catch {return;}
        if(typeof frame.seq==='number') {
          if(frame.seq<=lastFrame) return;
          lastFrame=frame.seq;
        }
        if(frame.type==='welcome'&&frame.config&&frame.playerId&&frame.teamId) {
          if(frame.role==='visitor') {
            closed=true;connection.close();notify({type:'loadError'});return;
          }
          approved=true;retry=0;nextSeq=frame.nextSeq??0;currentPlayer=frame.playerId;currentTeam=frame.teamId;seed=frame.config.seed;
          worldVersion=frame.config.worldVersion??3;
          notify({type:'remote',teamId:frame.teamId,playerId:frame.playerId,seed:frame.config.seed});
          notify({type:'save',state:'remote'});
        } else if(frame.type==='snapshot'&&frame.snapshot?.player&&frame.world) {
          if(frame.teamId&&frame.teamId!==currentTeam) {
            currentTeam=frame.teamId;
            notify({type:'remote',teamId:currentTeam,playerId:currentPlayer,seed});
          }
          const state=frame.snapshot;
          const player=state.player;
          const peers=Object.fromEntries(Object.entries(frame.world.players).filter(([id])=>id!==currentPlayer));
          notify({type:'player',state:{...state,facilities:contentFits(frame.world.facilities,state.facilities)},player:player!,
            inventory:state.inventory,deposits:frame.world.deposits,worldVersion,peers});
        } else if(frame.type==='reject'&&frame.requestId==='join') {
          closed=true;connection.close();notify({type:'loadError'});
        } else if(frame.requestId&&(frame.type==='reject'||frame.type==='ack')) {
          notify({type:'gather',code:frame.type==='ack'?'REMOTE_OK':frame.code??'INVALID'});
        }
      };
      connection.onclose=event=>{
        if(closed||connection!==socket) return;
        approved=false;
        if(event.code===1008 || retry>=4) {notify({type:'loadError'});return;}
        notify({type:'save',state:'connecting'});
        timer=window.setTimeout(()=>void connect(),Math.min(5000,500*2**retry++));
      };
    } catch {notify({type:'loadError'});}
  };
  notify({type:'save',state:'connecting'});
  void connect();
  return {
    postMessage(value:unknown) {
      if(!approved||socket?.readyState!==WebSocket.OPEN||!value||typeof value!=='object') return;
      socket.send(JSON.stringify({...value,seq:nextSeq++}));
    },
    terminate() {
      closed=true;window.clearTimeout(timer);socket?.close();
    },
  };
}
