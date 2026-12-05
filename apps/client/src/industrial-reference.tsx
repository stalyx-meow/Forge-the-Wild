import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { items, machines, nameOf, recipes } from '@ie/content';
import { ItemArt } from './pixel-items.js';

const catalog=[...recipes.values()];
const recipeLink=(target:EventTarget|null)=>target instanceof Element?target.closest<HTMLElement>('[data-recipe-link]'):null;

export function IndustrialReference({itemId,onExit}:{itemId?:string;onExit?:()=>void}) {
  const [filter,setFilter]=useState('');
  const [kind,setKind]=useState('');
  const [path,setPath]=useState(itemId?[itemId]:[]);
  const back=useRef<HTMLButtonElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const hovered=useRef<HTMLElement|null>(null);
  const restoreSearch=useRef(false);
  const current=path.at(-1);
  const description=current?items.get(current)?.description:undefined;
  const query=filter.trim().toLowerCase();
  const matches=(id:string)=>id.includes(query)||nameOf(id).toLowerCase().includes(query);
  const producers=current?catalog.filter(recipe=>Object.hasOwn(recipe.outputs,current)):[];
  const usesItem=!!current&&!producers.length;
  const visible=current?(usesItem?catalog.filter(recipe=>Object.hasOwn(recipe.inputs,current)):producers):
    catalog.filter(recipe=>(!kind||recipe.machine===kind)&&(!query||
      matches(recipe.machine)||Object.keys(recipe.inputs).some(matches)||Object.keys(recipe.outputs).some(matches)));

  useEffect(()=>{
    hovered.current=null;
    if(current) {back.current?.focus({preventScroll:true});return;}
    if(restoreSearch.current) {
      search.current?.focus({preventScroll:true});
      restoreSearch.current=false;
    }
  },[current]);

  const open=(id:string)=>{
    if(id!==current) setPath(previous=>[...previous,id]);
  };
  const goBack=()=>{
    if(path.length===1&&onExit) {onExit();return;}
    restoreSearch.current=path.length===1;
    setPath(previous=>previous.slice(0,-1));
  };
  const stockList=(stock:Record<string,number>)=><div className="recipe-stock-links">
    {Object.entries(stock).map(([id,count])=>{
      const content=<><ItemArt id={id}/><span>{nameOf(id)} × {count}</span></>;
      return id===current?<span className="recipe-stock-item" key={id}>{content}</span>:
        <button type="button" className="recipe-stock-item recipe-link" data-recipe-link={id} key={id} onClick={()=>open(id)}>
          {content}
        </button>;
    })}
  </div>;

  return <section className={itemId?'workbench-guide':'industrial-reference'} aria-label={current?'物品配方':undefined}
    onPointerOver={event=>{if(event.pointerType!=='touch') hovered.current=recipeLink(event.target);}}
    onPointerLeave={()=>{hovered.current=null;}}
    onKeyDown={event=>{
      if(event.ctrlKey||event.altKey||event.metaKey||event.repeat) return;
      if(current&&event.key==='Escape') {
        event.preventDefault();
        event.stopPropagation();
        goBack();
      }
      if(event.key.toLowerCase()==='r'&&!(event.target instanceof HTMLElement&&event.target.closest('input,select,textarea'))) {
        const link=hovered.current?.isConnected?hovered.current:recipeLink(event.target);
        if(link?.dataset.recipeLink) {
          event.preventDefault();
          open(link.dataset.recipeLink);
        }
      }
    }}>
    {current?<div className="workbench-guide-heading">
      <button type="button" className="ie-button" ref={back} onClick={goBack}
        aria-label={path.length>1?'上一步':onExit?'返回工作台':'返回配方列表'}>
        <ArrowLeft size={15}/>{path.length>1?'上一步':onExit?'工作台':'配方列表'} <kbd aria-hidden="true">Esc</kbd>
      </button>
      <ItemArt id={current}/><h3>{nameOf(current)}</h3><span className="recipe-follow-key"><kbd>R</kbd> 追查物品</span>
    </div>:<div className="survey-form-row">
      <label>设备 <select value={kind} onChange={event=>setKind(event.target.value)}>
        <option value="">所有设备</option>
        {[...machines.values()].filter(machine=>machine.recipes.length).map(machine=>
          <option key={machine.id} value={machine.id}>{nameOf(machine.id)}</option>)}
      </select></label>
      <label className="reference-search">物品 <input ref={search} value={filter} onChange={event=>setFilter(event.target.value)} placeholder="搜索原料或产物"/></label>
    </div>}
    {description&&<p className="recipe-item-description">{description}</p>}
    {path.length>1&&<nav className="recipe-path" aria-label="配方路径">
      {path.map((id,index)=><span key={index}>
        {index>0&&<ChevronRight size={12} aria-hidden="true"/>}
        {index===path.length-1?<span aria-current="page">{nameOf(id)}</span>:
          <button type="button" className="recipe-link" onClick={()=>setPath(path.slice(0,index+1))}>{nameOf(id)}</button>}
      </span>)}
    </nav>}
    {usesItem&&visible.length>0&&<p className="muted">可作为原料</p>}
    <div className="reference-scroll" key={current} tabIndex={0} role="region" aria-label="生产配方">
      <table className="compact-table">
        <thead><tr><th>设备</th><th>投入</th><th>产出</th><th>工时 / 热级</th></tr></thead>
        <tbody>{visible.map(recipe=><tr key={recipe.id}>
          <td>{recipe.machine===current?nameOf(recipe.machine):
            <button type="button" className="recipe-link" data-recipe-link={recipe.machine} onClick={()=>open(recipe.machine)}>
              {nameOf(recipe.machine)}
            </button>}</td>
          <td>{stockList(recipe.inputs)}</td><td>{stockList(recipe.outputs)}</td>
          <td className="number">{recipe.seconds} s{recipe.heatLevel>0?` · ${['','低温','中温','高温'][recipe.heatLevel]}`:''}</td>
        </tr>)}
        {!visible.length&&<tr><td colSpan={4}>{current?'此物品暂无登记的制作配方。':'没有匹配的配方'}</td></tr>}</tbody>
      </table>
    </div>
  </section>;
}
