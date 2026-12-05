import { ChevronDown, ChevronUp, Grip, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, PointerEvent, ReactNode, Ref } from 'react';

export function Button({className='', ...props}: ButtonHTMLAttributes<HTMLButtonElement>&{ref?:Ref<HTMLButtonElement>}) {
  return <button type="button" className={`ie-button ${className}`} {...props}/>;
}

export function Meter({value,label,tone='green'}:{value:number;label:string;tone?:'green'|'orange'|'blue'}) {
  const percent = Math.max(0,Math.min(100,value));
  return <div className={`ie-meter ${tone}`} role="progressbar" aria-label={label} aria-valuenow={percent}>
    <span style={{width:`${percent}%`}}/>
  </div>;
}

export function ItemSlot({label,count,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{
  label:string; count?:number; children?:ReactNode;
}) {
  return <Button {...props} className={`ie-slot ${props.className ?? ''}`} aria-label={label} title={props.title??label}>{children}{count !== undefined && <small>{count}</small>}</Button>;
}

export function GameWindow({title,icon,children,close,windowKey,onFocus,layer=10,defaultWidth=760}:{
  title:string;icon:ReactNode;children:ReactNode;close:()=>void;windowKey:string;onFocus?:()=>void;layer?:number;defaultWidth?:number;
}) {
  const key = `ie-window-${windowKey}`;
  const heading = useId();
  const panel = useRef<HTMLElement>(null);
  const [collapsed,setCollapsed] = useState(false);
  const [layout,setLayout] = useState<{x?:number;y?:number;w?:number;h?:number}>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; }
    catch { return {}; }
  });
  const drag = (event: PointerEvent<HTMLElement>, resizing: boolean) => {
    if (event.button !== 0 || !panel.current) return;
    if (!resizing && (event.target as HTMLElement).closest('button')) return;
    const target = event.currentTarget;
    const start = panel.current.getBoundingClientRect();
    const scale = Number(getComputedStyle(panel.current).getPropertyValue('--ie-scale')) || 1;
    const left = start.left / scale, top = start.top / scale;
    const width = start.width / scale, height = start.height / scale;
    const px = event.clientX, py = event.clientY;
    let next = layout;
    target.setPointerCapture(event.pointerId);
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const dx = (e.clientX-px)/scale, dy = (e.clientY-py)/scale;
      const maximumWidth = Math.max(240,window.innerWidth/scale-left-8);
      const maximumHeight = Math.max(120,window.innerHeight/scale-top-8);
      const bound = (value:number,min:number,max:number) => Math.min(Math.max(min,max),Math.max(min,value));
      const snap = (value:number,max:number) => value < 24 ? 8 : max-value < 24 ? max : value;
      next = resizing ? {x:left,y:top,w:bound(width+dx,Math.min(390,maximumWidth),maximumWidth),h:bound(height+dy,Math.min(240,maximumHeight),maximumHeight)} :
        {...layout,x:snap(bound(left+dx,8,window.innerWidth/scale-width-8),Math.max(8,window.innerWidth/scale-width-8)),y:snap(bound(top+dy,8,window.innerHeight/scale-height-8),Math.max(8,window.innerHeight/scale-height-8))};
      setLayout(next);
    };
    const stop = () => {
      try { localStorage.setItem(key,JSON.stringify(next)); } catch { /* Storage is optional. */ }
      target.removeEventListener('pointermove',move);
    };
    target.addEventListener('pointermove',move);
    target.addEventListener('lostpointercapture',stop,{once:true});
  };
  return <section ref={panel} role="dialog" aria-labelledby={heading} onPointerDown={onFocus} onFocus={onFocus} className="ie-window"
    onKeyDown={event=>{
      if(event.key!=='Escape'||event.repeat||event.altKey||event.ctrlKey||event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}
    style={{zIndex:layer,left:layout.x===undefined?undefined:`clamp(8px, ${layout.x}px, calc(100vw / var(--ie-scale, 1) - min(${layout.w ?? defaultWidth}px, 100vw / var(--ie-scale, 1) - 24px) - 8px))`,
      top:layout.y===undefined?undefined:`min(${layout.y}px, calc(100dvh / var(--ie-scale, 1) - ${collapsed ? 48 : 240}px))`,
      width:layout.w??defaultWidth,height:collapsed?undefined:layout.h,transform:layout.x===undefined?undefined:'none'}}>
    <header className="ie-window-title" onPointerDown={event=>drag(event,false)}>
      <Grip size={15} className="ie-grip"/>{icon}<h2 id={heading}>{title}</h2>
      <Button aria-label={collapsed?'展开窗口':'折叠窗口'} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</Button>
      <Button className="ie-window-close" aria-label="关闭窗口" aria-keyshortcuts="Escape" onClick={close}><X size={17}/><kbd aria-hidden="true">Esc</kbd></Button>
    </header>
    {!collapsed && <><div className="ie-window-body">{children}</div><span className="ie-resize" aria-hidden="true" onPointerDown={event=>drag(event,true)}/></>}
  </section>;
}
