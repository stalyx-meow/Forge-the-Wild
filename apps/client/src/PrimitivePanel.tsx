import type { Ref } from 'react';
import { items,machines,nameOf } from '@ie/content';
import { Button } from '@ie/ui-kit';
import type { Action } from '@ie/protocol';
import { facilitySize,isLinkItem,linkKinds,railSignal } from '@ie/simulation';
import type { Snapshot } from '@ie/simulation';
import { ItemArt } from './pixel-items.js';

const buildItems=[...machines.keys(),...Object.keys(linkKinds),'rail_track'];
export const directions=['↑','→','↓','←'];

export const isBuildItem=(id:string)=>machines.has(id)||isLinkItem(id)||id==='rail_track';

export function buildChoices(state:Snapshot) {
  return buildItems.filter(id=>(state.inventory[id]??0)>0 && (id!=='rail_track'||!!state.railway));
}

export function BuildPanel({state,tile,occupied,available,choice,rotation,rotate,select,send,disabled,placeButton,connections}:{
  state:Snapshot;tile:{x:number;y:number};occupied:boolean;available:string[];choice:string;rotation:number;rotate:()=>void;select:(id:string)=>void;
  send:(action:Action)=>void;disabled:boolean;placeButton:Ref<HTMLButtonElement>;connections:string[];
}) {
  const line=isLinkItem(choice)?choice:null;
  const track=choice==='rail_track';
  const footprint=machines.has(choice)?facilitySize(choice,rotation):null;
  const layout=state.links?.filter(wire=>wire.x===tile.x&&wire.y===tile.y)??[];
  const signal=state.railway?railSignal(state.railway,tile.x,tile.y):undefined;

  const place=()=>{
    if(!choice) return;
    if(line) send({action:'linkBuild',itemId:line,...tile,rotation});
    else if(track) send({action:'railBuild',...tile});
    else send({action:'place',kind:choice,...tile,rotation});
  };

  return <section className="survey-control-section survey-build">
    <h2>背包中的建造物品</h2>
    <p>点击地图指定建造位置，也可用方向键移动选框。</p>
    <div className="survey-build-choice">
      {choice&&<ItemArt id={choice}/>}
      <select aria-label="待放置设备" value={choice} disabled={!choice} onChange={event=>select(event.target.value)}>
        {!choice&&<option value="">背包里没有可放置物品</option>}
        {available.map(id=><option key={id} value={id}>{nameOf(id)} · {state.inventory[id]}</option>)}
      </select>
    </div>
    <div className="survey-actions">
      <Button aria-label="转动建造方向" aria-keyshortcuts="R" disabled={!choice||track} onClick={rotate}>
        {line?directions[rotation]:`${rotation*90}°`} <kbd aria-hidden="true">R</kbd>
      </Button>
      <Button ref={placeButton} className="primary" aria-keyshortcuts="Enter" disabled={disabled||!choice||(track?!!signal:line?layout.some(wire=>wire.item===line):occupied)}
        onClick={place}>{line?'铺设管线':track?'铺设轨道':'放置设备'} <kbd aria-hidden="true">Enter</kbd></Button>
    </div>
    {footprint&&<p className="survey-build-footprint">占地 <span className="number">{footprint.width} × {footprint.height}</span> 格</p>}
    {line&&<section className="survey-ports" role="group" aria-label="附近设备端口">
      <h3>附近设备端口</h3>
      {connections.length?<ul>{connections.map((label,index)=><li key={index}>{label}</li>)}</ul>:<p>附近没有同类端口。可沿已有管线继续铺设。</p>}
    </section>}
    {!!layout.length&&<details className="survey-line-settings"><summary>此处管线</summary>
      {layout.map(wire=><div className="survey-stock" key={wire.item}>
        <span>{nameOf(wire.item)} {directions[wire.rotation]} · {Object.values(wire.stock).reduce((sum,value)=>sum+value,0)}</span>
        {(wire.item==='item_pipe'||wire.item==='smart_pipe')&&<select aria-label="物品过滤" value={wire.filter??''} disabled={disabled}
          onChange={event=>send({action:'linkFilter',itemId:wire.item,x:wire.x,y:wire.y,filter:event.target.value})}>
          <option value="">无过滤</option>
          {[...items.values()].filter(item=>item.kind==='solid'&&!item.id.startsWith('heat_')).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
        </select>}
        <Button disabled={disabled} onClick={()=>send({action:'linkRemove',itemId:wire.item,x:wire.x,y:wire.y,rotation:wire.rotation})}>拆除</Button>
      </div>)}
    </details>}
  </section>;
}
