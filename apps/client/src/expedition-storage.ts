import type { ExpeditionSave } from '@ie/simulation';

interface SaveRecord { revision:number; state:unknown }
const STORE='worlds';
const BACKUPS='previous-format';

export function openExpeditions():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('industrial-era-expeditions',2);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if(!db.objectStoreNames.contains(BACKUPS)) db.createObjectStore(BACKUPS);
    };
    request.onblocked=()=>reject(new Error('Database upgrade is blocked'));
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
    request.onerror=()=>reject(request.error);
  });
}

export function loadExpedition(db:IDBDatabase,seed:number):Promise<SaveRecord|undefined> {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly');
    const request=tx.objectStore(STORE).get(seed);
    request.onsuccess=()=>{
      const entry=request.result;
      if(entry===undefined) resolve(undefined);
      else if(entry && Number.isSafeInteger(entry.revision) && entry.revision>0) resolve(entry);
      else reject(new Error('Invalid expedition record'));
    };
    tx.onabort=()=>reject(tx.error);
  });
}

export function commitExpedition(db:IDBDatabase,expected:number,state:ExpeditionSave):Promise<number> {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([STORE,BACKUPS],'readwrite',{durability:'strict'});
    const store=tx.objectStore(STORE);
    const lookup=store.get(state.seed);
    const revision=expected+1;
    let stale=false;
    lookup.onsuccess=()=>{
      if((lookup.result?.revision??0)!==expected) {
        stale=true;
        tx.abort();
        return;
      }
      if(lookup.result?.state?.format===1&&state.format===2) tx.objectStore(BACKUPS).put(lookup.result,state.seed);
      store.put({revision,state},state.seed);
    };
    tx.oncomplete=()=>resolve(revision);
    tx.onabort=()=>reject(stale?new Error('SAVE_CONFLICT'):tx.error??new Error('SAVE_FAILED'));
  });
}
