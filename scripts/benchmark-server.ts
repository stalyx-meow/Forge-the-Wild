import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { performance } from 'node:perf_hooks';

const hash=createHash('sha256');
for(const file of ['items','machines','recipes']) hash.update(readFileSync(new URL(`../content/${file}.json`,import.meta.url)));
const contentHash=hash.digest('hex');
for(const size of [1,8,32]) {
  const accounts=Array.from({length:size},(_,index)=>({playerId:'bench-'+index,teamId:'bench',role:'member',
    token:`bench-session-${String(index).padStart(32,'0')}`}));
  const child=spawn(process.execPath,['apps/server/src/index.ts'],{
    env:{...process.env,PORT:'0',IE_ACCOUNTS:JSON.stringify(accounts),IE_PROFILE:'1'},stdio:['ignore','pipe','pipe'],
  });
  const lines=createInterface({input:child.stdout});
  const clients:WebSocket[]=[];
  const intervals:number[]=[];
  let bytes=0,rss=0,collect=false;
  let stderr='';
  child.stderr.on('data',data=>{stderr+=String(data);});
  try {
    const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(6000)}),
      once(child,'exit').then(()=>{throw new Error(stderr);})]);
    const address=String(line).match(/ws:\/\/127\.0\.0\.1:\d+$/)?.[0];
    if(!address) throw new Error('No server address');
    lines.on('line',value=>{if(value.startsWith('{')) rss=JSON.parse(value).rss??rss;});
    await Promise.all(accounts.map(async account=>{
      const socket=new WebSocket(address);
      clients.push(socket);
      let previous:number|undefined;
      const joined=new Promise<void>((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error('Join timed out')),5000);
        socket.addEventListener('message',event=>{
          const frame=JSON.parse(event.data);
          if(frame.type==='welcome'&&frame.playerId===account.playerId) {clearTimeout(timeout);resolve();}
          if(frame.type==='snapshot'&&frame.snapshot?.player&&collect) {
            bytes+=Buffer.byteLength(event.data);
            const now=performance.now();
            if(previous!==undefined) intervals.push(now-previous);
            previous=now;
          }
        });
      });
      await once(socket,'open',{signal:AbortSignal.timeout(5000)});
      socket.send(JSON.stringify({v:1,type:'hello',seq:0,requestId:'join',payload:{token:account.token,contentHash}}));
      await joined;
    }));
    const start=performance.now();
    collect=true;
    await new Promise(resolve=>setTimeout(resolve,2200));
    collect=false;
    intervals.sort((a,b)=>a-b);
    if(!intervals.length) throw new Error('No snapshot intervals');
    console.log(JSON.stringify({clients:size,p95SnapshotMs:Math.round(intervals[Math.ceil(intervals.length*.95)-1]),
      totalKiBPerSecond:Math.round(bytes/(performance.now()-start)*1000/1024),serverRssMiB:Math.round(rss/1024/1024)}));
  } finally {
    for(const socket of clients) socket.close();
    lines.close();
    if(child.exitCode===null&&child.signalCode===null) {
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
  }
}
