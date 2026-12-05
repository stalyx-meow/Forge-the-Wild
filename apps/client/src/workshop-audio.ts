import { useEffect,useRef,useState } from 'react';
import { playerTile } from '@ie/simulation';
import type { Snapshot } from '@ie/simulation';

type Cue='work'|'train'|'alarm'|'action';

function createAudio() {
  const audio=new AudioContext();
  const master=audio.createGain();
  master.gain.value=.13;
  master.connect(audio.destination);
  const wind=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate);
  const wave=wind.getChannelData(0);
  let random=17;
  for(let i=0;i<wave.length;i++) {
    random=(Math.imul(random,1664525)+1013904223)>>>0;
    wave[i]=(random/0x100000000)*2-1;
  }
  const breeze=audio.createBufferSource();
  const filter=audio.createBiquadFilter();
  const ambience=audio.createGain();
  filter.type='lowpass';filter.frequency.value=370;
  ambience.gain.value=.08;breeze.buffer=wind;breeze.loop=true;
  breeze.connect(filter).connect(ambience).connect(master);breeze.start();

  const cues:Record<Cue,{notes:number[];seconds:number;wave:OscillatorType}>={
    work:{notes:[74,108],seconds:.12,wave:'triangle'},
    train:{notes:[65,94],seconds:.17,wave:'triangle'},
    alarm:{notes:[256,384,256],seconds:.64,wave:'sine'},
    action:{notes:[530,650],seconds:.12,wave:'sine'},
  };
  return {
    start:()=>audio.resume(),
    stop:()=>audio.suspend(),
    close:()=>audio.close(),
    cue(name:Cue,volume:number) {
      if(audio.state!=='running'||volume<.015) return;
      const {notes,seconds,wave}=cues[name];
      const now=audio.currentTime;
      const part=seconds/notes.length;
      notes.forEach((note,index)=>{
        const oscillator=audio.createOscillator(),volumeNode=audio.createGain();
        const start=now+index*part,end=start+part;
        oscillator.type=wave;oscillator.frequency.value=note;
        volumeNode.gain.setValueAtTime(.0001,start);
        volumeNode.gain.exponentialRampToValueAtTime(Math.max(.002,volume*.3),start+.009);
        volumeNode.gain.exponentialRampToValueAtTime(.0001,end);
        oscillator.connect(volumeNode).connect(master);
        oscillator.start(start);oscillator.stop(end);
      });
    },
  };
}

function distanceVolume(distance:number) { return 1/(1+(distance/4)**2); }

export function useWorkshopAudio(snapshot:Snapshot|null,feedback:string|null) {
  const audio=useRef<ReturnType<typeof createAudio>|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [unavailable,setUnavailable]=useState(false);
  const last=useRef({machines:0,trains:0,wave:0,feedback:null as string|null});
  useEffect(()=>()=>{void audio.current?.close();},[]);
  useEffect(()=>{
    if(enabled&&!snapshot) {void audio.current?.stop();setEnabled(false);}
  },[enabled,snapshot]);
  useEffect(()=>{
    if(!enabled||!snapshot?.player||!audio.current) return;
    const player=playerTile(snapshot.player);
    const distance=(x:number,y:number)=>Math.hypot(x-player.x,y-player.y);
    const current=last.current;
    if(snapshot.tick-current.machines>=TICKS_FOR_MACHINE) {
      current.machines=snapshot.tick;
      const loudest=Math.max(0,...(snapshot.facilities??[]).filter(f=>f.enabled&&f.job).map(f=>distanceVolume(distance(f.x,f.y))));
      audio.current.cue('work',loudest);
    }
    if(snapshot.tick-current.trains>=12) {
      current.trains=snapshot.tick;
      const rail=snapshot.railway;
      const loudest=rail?Math.max(0,...Object.values(rail.trains).filter(train=>train.reservedTile).map(train=>{
        const tile=rail.tiles[train.tile];
        return tile?distanceVolume(distance(tile.x,tile.y)):0;
      })):0;
      audio.current.cue('train',loudest);
    }
    const wave=snapshot.defense?.wave??0;
    if(wave>current.wave) audio.current.cue('alarm',.8);
    if(feedback!==current.feedback&&(feedback==='OK'||feedback==='REMOTE_OK')) audio.current.cue('action',.55);
    current.wave=wave;current.feedback=feedback;
  },[enabled,snapshot,feedback]);
  return {enabled,unavailable,toggle:async()=>{
    try {
      if(enabled) {await audio.current?.stop();setEnabled(false);}
      else {audio.current??=createAudio();await audio.current.start();setEnabled(true);}
    } catch {setUnavailable(true);}
  }};
}
const TICKS_FOR_MACHINE=20;
