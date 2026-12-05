import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { items, machines, nameOf } from '@ie/content';
import { ItemArt } from './pixel-items.js';

export function ItemTooltip({itemId,anchor,owned,dismiss}:{
  itemId:string;anchor:HTMLElement;owned:number;dismiss:()=>void;
}) {
  const tip=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState<{left:number;top:number}>();
  useLayoutEffect(()=>{
    const place=()=>{
      if(!anchor.isConnected||!tip.current) return;
      const bounds=anchor.getBoundingClientRect();
      const {width,height}=tip.current.getBoundingClientRect();
      const left=bounds.right+10+width<=window.innerWidth-8?bounds.right+10:bounds.left-width-10;
      const top=Math.min(window.innerHeight-height-8,bounds.top);
      setPosition({left:Math.max(8,left),top:Math.max(8,top)});
    };
    place();
    window.addEventListener('resize',place);
    window.addEventListener('scroll',dismiss,true);
    return ()=>{
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',dismiss,true);
    };
  },[anchor,dismiss,itemId]);

  const item=items.get(itemId);
  if(!item) return null;
  const machine=machines.get(itemId);
  const type=machine?'设备':item.kind==='liquid'?'液体':item.kind==='gas'?'气体':'固体物品';
  return createPortal(<div ref={tip} className="item-tooltip" role="tooltip"
      style={{...position,visibility:position?'visible':'hidden'}}>
    <div className="item-tooltip-heading"><ItemArt id={itemId}/><div><strong>{nameOf(itemId)}</strong><small>{type}</small></div></div>
    <p className="item-tooltip-description">{item.description}</p>
    <dl>
      <div><dt>背包持有</dt><dd>{owned}</dd></div>
      <div><dt>堆叠上限</dt><dd>{item.stack}</dd></div>
      {machine&&<div><dt>占地</dt><dd>{machine.size.join(' × ')} 格</dd></div>}
    </dl>
    <span className="item-tooltip-shortcut"><kbd>R</kbd> 查看配方</span>
  </div>,document.body);
}
