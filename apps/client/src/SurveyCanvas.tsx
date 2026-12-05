import { Application, Sprite, Texture } from 'pixi.js';
import { useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { UNITS_PER_TILE } from '@ie/simulation';
import type { DefenseState, Facility, GroundDrop, Link, PlayerPosition, Railway } from '@ie/simulation';
import { CHUNK_SIZE, TILE_PIXELS } from '@ie/world';
import type { Chunk } from '@ie/world';
import { EXPLORER_FOOT, EXPLORER_HEIGHT, EXPLORER_WIDTH, paintExplorer } from './explorer-art.js';
import { loadIndustrialAtlas } from './industrial-atlas.js';
import { paintSurvey, SURVEY_SIZE } from './survey-art.js';

const makeCanvas=(width:number,height:number)=>{
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas;
};
const EXPEDITION_HEIGHT=22*TILE_PIXELS;
const EXPEDITION_WIDTH=CHUNK_SIZE*TILE_PIXELS;

export function SurveyCanvas({chunks,grid,onTile,player,facilities,links,railway,defense,drops,peers,selected,buildPreview,ports=[]}:{
  chunks:readonly Chunk[]; grid:boolean; onTile:(x:number,y:number,activate:boolean)=>void; player:PlayerPosition|null; facilities?:readonly Facility[]; links?:readonly Link[]; railway?:Railway; defense?:DefenseState; drops?:readonly GroundDrop[]; peers?:Record<string,PlayerPosition>; selected:{x:number;y:number};
  buildPreview?:{x:number;y:number;width:number;height:number;arrow?:string};
  ports?:readonly {x:number;y:number;kind:string;direction:string;label:string}[];
}) {
  const host=useRef<HTMLDivElement>(null);
  const selection=useRef<HTMLDivElement>(null);
  const overlay=useRef<HTMLDivElement>(null);
  const latest=useRef({chunks,grid,player,facilities,links,railway,defense,drops,peers,selected});
  latest.current={chunks,grid,player,facilities,links,railway,defense,drops,peers,selected};
  const view=useRef({x:0,y:0,scale:1,width:1,height:1,originX:0,originY:0});

  useEffect(()=>{
    const element=host.current!;
    const outline=selection.current!;
    const art=makeCanvas(SURVEY_SIZE,SURVEY_SIZE);
    const landscape=makeCanvas(SURVEY_SIZE,SURVEY_SIZE);
    const character=makeCanvas(EXPLORER_WIDTH,EXPLORER_HEIGHT);
    const app=new Application();
    let disposed=false;
    let observer:ResizeObserver|undefined;
    let animation=0;
    let previousChunks:readonly Chunk[]|undefined, previousGrid:boolean|undefined;
    let target:PlayerPosition|null=null, fromX=0,fromY=0,nextX=0,nextY=0,started=0;
    let previousPose='', previousLayout='';
    let artRevision=0, poseRevision=0;
    let atlas:HTMLImageElement|undefined;
    void loadIndustrialAtlas().then(image=>{
      if(disposed) return;
      atlas=image;
      previousChunks=undefined;
      element.dataset.atlas='ready';
    }).catch(()=>{if(!disposed) element.dataset.atlas='fallback';});

    const setView=(x:number,y:number,scale:number,width:number,height:number)=>{
      const {chunks,selected}=latest.current;
      const originX=chunks[0].cx*CHUNK_SIZE,originY=chunks[0].cy*CHUNK_SIZE;
      view.current={x,y,scale,width,height,originX,originY};
      overlay.current!.style.transform=`translate(${-x*scale}px,${-y*scale}px) scale(${scale})`;
      const left=((selected.x-originX)*TILE_PIXELS-x)*scale;
      const top=((selected.y-originY)*TILE_PIXELS-y)*scale;
      const size=TILE_PIXELS*scale;
      outline.hidden=left>=width||top>=height||left+size<=0||top+size<=0;
      if(!outline.hidden) {
        outline.style.translate=`${left}px ${top}px`;
        outline.style.width=outline.style.height=`${size}px`;
      }
    };
    const draw=(now:number,width:number,height:number)=>{
      const {chunks,grid,player,facilities,links,railway,defense,drops}=latest.current;
      const machines=facilities?.map(f=>`${f.id}:${f.kind}:${f.rotation}:${!!f.job}`).join(';')??'';
      const wires=links?.map(f=>`${f.x},${f.y}:${f.item}:${f.rotation}`).join(';')??'';
      const transit=railway&&Object.values(railway.trains).map(train=>train.tile+':'+train.reservedTile).join(';');
      const creatures=defense&&Object.values(defense.creatures).map(actor=>actor.x+','+actor.y).join(';');
      const ground=drops?.map(pile=>pile.id+':'+Object.keys(pile.stock).join(',')).join(';');
      const layout=ground+'|'+machines+'|'+wires+'|'+railway?.topologyVersion+'|'+transit+'|'+creatures;
      if(chunks!==previousChunks) paintSurvey(landscape,chunks,false,[],[],undefined,undefined,atlas);
      if(chunks!==previousChunks || grid!==previousGrid || layout!==previousLayout) {
        paintSurvey(art,chunks,grid,facilities,links,railway,defense,atlas,landscape,drops);
        previousLayout=layout;
        previousChunks=chunks;
        previousGrid=grid;
        artRevision++;
      }
      const blend=Math.min(1,(now-started)/100);
      if(player!==target) {
        fromX=target?fromX+(nextX-fromX)*blend:player?.x??0;
        fromY=target?fromY+(nextY-fromY)*blend:player?.y??0;
        nextX=player?.x??0;
        nextY=player?.y??0;
        started=now;
        target=player;
      }
      const scale=player?Math.max(width/EXPEDITION_WIDTH,height/EXPEDITION_HEIGHT):Math.max(width,height)/SURVEY_SIZE;
      const visibleWidth=width/scale,visibleHeight=height/scale;
      if(player) {
        const t=Math.min(1,(now-started)/100);
        const tileX=(fromX+(nextX-fromX)*t)/UNITS_PER_TILE;
        const tileY=(fromY+(nextY-fromY)*t)/UNITS_PER_TILE;
        const localX=(tileX-chunks[0].cx*CHUNK_SIZE)*TILE_PIXELS;
        const localY=(tileY-chunks[0].cy*CHUNK_SIZE)*TILE_PIXELS;
        const x=Math.max(0,Math.min(SURVEY_SIZE-visibleWidth,localX-visibleWidth/2));
        const y=Math.max(0,Math.min(SURVEY_SIZE-visibleHeight,localY-visibleHeight/2));
        setView(x,y,scale,width,height);
        const frame=player.moving?Math.floor(now/(player.sprinting?80:120))%4:0;
        const pose=`${player.facingX}/${player.facingY}/${player.moving}/${frame}`;
        if(previousPose!==pose) {
          paintExplorer(character,player,frame);
          previousPose=pose;
          poseRevision++;
        }
        if(element.dataset.walking!=='true') element.dataset.walking='true';
        return {footX:localX-x,footY:localY-y};
      }
      if(element.dataset.walking!=='false') element.dataset.walking='false';
      setView((SURVEY_SIZE-visibleWidth)/2,(SURVEY_SIZE-visibleHeight)/2,scale,width,height);
      return null;
    };

    const useCanvasFallback=()=>{
      const fallback=makeCanvas(1,1);
      const context=fallback.getContext('2d')!;
      fallback.setAttribute('aria-label','程序化地形区块图');
      element.prepend(fallback);
      const repaint=(now:number)=>{
        const width=Math.max(1,element.clientWidth),height=Math.max(1,element.clientHeight);
        if(fallback.width!==width) fallback.width=width;
        if(fallback.height!==height) fallback.height=height;
        const actor=draw(now,width,height);
        const {x,y,scale}=view.current;
        context.imageSmoothingEnabled=false;
        context.drawImage(art,x,y,width/scale,height/scale,0,0,width,height);
        if(actor) {
          context.drawImage(character,(actor.footX-EXPLORER_WIDTH/2)*scale,(actor.footY-EXPLORER_FOOT)*scale,EXPLORER_WIDTH*scale,EXPLORER_HEIGHT*scale);
        }
        animation=requestAnimationFrame(repaint);
      };
      animation=requestAnimationFrame(repaint);
    };

    const boot=async()=>{
      try {
        await app.init({resizeTo:element,preference:'webgl',antialias:false,background:'#899c66',
          autoDensity:true,resolution:Math.min(devicePixelRatio,2)});
      } catch {
        if(!disposed) useCanvasFallback();
        return;
      }
      if(disposed) {app.destroy(true);return;}
      const terrainTexture=Texture.from(art), actorTexture=Texture.from(character);
      terrainTexture.source.scaleMode=actorTexture.source.scaleMode='nearest';
      const terrain=new Sprite(terrainTexture), actor=new Sprite(actorTexture);
      actor.anchor.set(.5,EXPLORER_FOOT/EXPLORER_HEIGHT);
      app.stage.addChild(terrain,actor);
      const others=new Map<string,Sprite>();
      let shownArt=0, shownPose=0;
      const render=()=>{
        const {width,height}=app.screen;
        if(!width||!height) return;
        const position=draw(performance.now(),width,height);
        if(shownArt!==artRevision) {terrainTexture.source.update();shownArt=artRevision;}
        if(shownPose!==poseRevision) {actorTexture.source.update();shownPose=poseRevision;}
        const visible=view.current;
        const {scale}=visible;
        terrain.scale.set(scale);
        terrain.position.set(-visible.x*scale,-visible.y*scale);
        const crew=latest.current.peers??{};
        const chunk=latest.current.chunks[0];
        for(const [id,other] of others) if(!Object.hasOwn(crew,id)) {other.destroy();others.delete(id);}
        for(const [id,peer] of Object.entries(crew)) {
          let other=others.get(id);
          if(!other) {
            other=new Sprite(actorTexture);other.anchor.copyFrom(actor.anchor);other.tint='#9ac0b8';
            others.set(id,other);app.stage.addChild(other);
          }
          other.scale.set(scale);
          const tx=(peer.x/UNITS_PER_TILE-chunk.cx*CHUNK_SIZE)*TILE_PIXELS-visible.x;
          const ty=(peer.y/UNITS_PER_TILE-chunk.cy*CHUNK_SIZE)*TILE_PIXELS-visible.y;
          other.position.set(tx*scale,ty*scale);
        }
        actor.visible=position!==null;
        if(position) {
          actor.scale.set(scale);
          actor.position.set(position.footX*scale,position.footY*scale);
        }
      };
      render();
      app.canvas.setAttribute('aria-label','程序化地形区块图');
      element.prepend(app.canvas);
      app.ticker.add(render);
      observer=new ResizeObserver(()=>app.queueResize());
      observer.observe(element);
    };
    void boot();
    return ()=>{
      disposed=true;
      cancelAnimationFrame(animation);
      observer?.disconnect();
      if(observer) app.destroy(true,{children:true,texture:true,textureSource:true});
    };
  },[]);

  const selectAt=(event:MouseEvent<HTMLDivElement>,activate=false)=>{
    const bounds=event.currentTarget.getBoundingClientRect();
    if(!bounds.width||!bounds.height) return;
    const {x,y,scale,width,height,originX,originY}=view.current;
    const localX=x+(event.clientX-bounds.left)*width/bounds.width/scale;
    const localY=y+(event.clientY-bounds.top)*height/bounds.height/scale;
    if(localX>=0&&localX<SURVEY_SIZE&&localY>=0&&localY<SURVEY_SIZE) {
      onTile(originX+Math.floor(localX/TILE_PIXELS),originY+Math.floor(localY/TILE_PIXELS),activate);
    }
  };
  return <div className="survey-canvas" ref={host} tabIndex={0} aria-label="世界地形图"
    onPointerMove={event=>{if(event.pointerType!=='touch') selectAt(event);}}
    onPointerEnter={event=>{if(event.pointerType!=='touch') selectAt(event);}}
    onClick={event=>selectAt(event,true)}>
    <div ref={selection} className="survey-tile-selection" aria-hidden="true" hidden/>
    <div ref={overlay} className="survey-build-overlay" aria-hidden="true">
      {buildPreview&&<div className="survey-build-preview" style={{
        left:(buildPreview.x-chunks[0].cx*CHUNK_SIZE)*TILE_PIXELS,top:(buildPreview.y-chunks[0].cy*CHUNK_SIZE)*TILE_PIXELS,
        width:buildPreview.width*TILE_PIXELS,height:buildPreview.height*TILE_PIXELS,
      }}>{buildPreview.arrow}</div>}
      {ports.map((port,index)=><span key={index} className="survey-port-mark" data-kind={port.kind} data-direction={port.direction} style={{
        left:(port.x-chunks[0].cx*CHUNK_SIZE)*TILE_PIXELS,top:(port.y-chunks[0].cy*CHUNK_SIZE)*TILE_PIXELS,
      }}>{port.direction==='in'?'入':port.direction==='out'?'出':'↔'}</span>)}
    </div>
  </div>;
}
