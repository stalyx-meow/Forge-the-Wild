import { ArrowRight, BookOpen, Hammer, Search, Star } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { nameOf, recipes } from '@ie/content';
import { Button, ItemSlot } from '@ie/ui-kit';
import { TICK_RATE } from '@ie/protocol';
import type { Action } from '@ie/protocol';
import type { Snapshot } from '@ie/simulation';
import { IndustrialReference } from './industrial-reference.js';
import { ItemTooltip } from './item-tooltip.js';
import { ItemArt } from './pixel-items.js';
import { isBuildItem } from './PrimitivePanel.js';
const allRecipes = [...recipes.values()].filter(recipe => recipe.machine === 'workbench');

const findInspectItem=(target:EventTarget|null)=>target instanceof Element?target.closest<HTMLElement>('[data-inspect-item], [data-drop-slot]'):null;

export function Inventory({state,send,build}:{state:Snapshot;send:(action:Action)=>void;build?:(item:string)=>void}) {
  const [query,setQuery] = useState('');
  const [selection,setSelection] = useState('planks');
  const [amount,setAmount] = useState(1);
  const [split,setSplit] = useState(false);
  const [from,setFrom] = useState<number | null>(null);
  const [onlyFavorites,setOnlyFavorites] = useState(false);
  const [favorites,setFavorites] = useState<string[]>([]);
  const [guide,setGuide] = useState<string|null>(null);
  const [inspected,setInspected] = useState<HTMLElement|null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const latest = useRef({slots:state.slots,send});
  latest.current={slots:state.slots,send};
  const search = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<string|null>(null);
  const dismiss = useCallback(()=>setInspected(null),[]);
  const owned=(id:string)=>state.inventory[id]??0;
  const queryText=query.trim().toLowerCase();
  const visible=allRecipes.filter(recipe=>Object.keys(recipe.outputs).some(id=>nameOf(id).includes(queryText)||id.includes(queryText)) &&
    (!onlyFavorites||favorites.includes(recipe.id)));
  const complete=(inputs:Record<string,number>)=>Object.entries(inputs).every(([id,n])=>owned(id)>=n*amount);
  const recipe=visible.find(recipe=>recipe.id===selection)??visible[0];
  const missing=!!recipe&&!complete(recipe.inputs);
  const product=recipe&&Object.keys(recipe.outputs)[0];
  const queueFull=state.queue.length>=8;
  const inspect=useCallback((node:HTMLElement|null)=>{
    const itemId=node?.dataset.inspectItem;
    if(!itemId) return;
    restoreFocus.current=itemId;
    setInspected(null);
    setGuide(itemId);
  },[]);
  const closeGuide=useCallback(()=>setGuide(null),[]);
  const discard=useCallback((slot:number,whole:boolean)=>{
    const stack=latest.current.slots[slot];
    if(!stack) return;
    latest.current.send({action:'drop',slot,itemId:stack.id,amount:whole?stack.amount:1});
  },[]);

  useEffect(()=>{
    if(guide) return;
    if(restoreFocus.current) {
      const id=restoreFocus.current;
      restoreFocus.current=null;
      const item=Array.from(surface.current?.querySelectorAll<HTMLElement>('button[data-inspect-item]')??[])
        .find(node=>node.dataset.inspectItem===id);
      item?.focus({preventScroll:true});
    }
  },[guide]);

  useEffect(()=>{
    const shortcuts=(event:KeyboardEvent)=>{
      if(event.altKey||event.ctrlKey||event.metaKey||event.repeat) return;
      if(event.target instanceof HTMLElement&&event.target.closest('input,select,textarea,[contenteditable="true"]')) return;
      if(event.key==='/'&&search.current) {
        event.preventDefault();
        search.current.focus();
      }
      const key=event.key.toLowerCase();
      if(guide||(key!=='r'&&key!=='q')) return;
      const focused=findInspectItem(event.target);
      const item=inspected?.isConnected?inspected:focused;
      if(!item||!surface.current?.contains(item)) return;
      if(key==='r') {
        event.preventDefault();
        inspect(item);
      } else if(item.dataset.dropSlot!==undefined) {
        event.preventDefault();
        discard(Number(item.dataset.dropSlot),event.shiftKey);
      }
    };
    window.addEventListener('keydown',shortcuts,true);
    return ()=>window.removeEventListener('keydown',shortcuts,true);
  },[guide,inspected,inspect,discard]);

  const transfer=(source:number,target:number)=>{
    const stack=state.slots[source];
    if(stack&&source!==target) send({action:'transfer',fromSlot:source,toSlot:target,amount:split?Math.max(1,Math.floor(stack.amount/2)):stack.amount});
    setFrom(null);
  };
  const inspectedId=inspected?.dataset.inspectItem;
  const selectedStack=from===null?null:state.slots[from];
  if(guide) return <IndustrialReference itemId={guide} onExit={closeGuide}/>;

  return <div ref={surface}
    onPointerOver={event=>{if(event.pointerType!=='touch') setInspected(findInspectItem(event.target));}}
    onPointerOut={event=>{
      if(findInspectItem(event.target)!==findInspectItem(event.relatedTarget)) dismiss();
    }}
    onFocus={event=>setInspected(findInspectItem(event.target))}
    onBlur={dismiss}
    onDragStart={dismiss}>
    <div className="inventory-body">
      <section className="inventory-section">
        <div className="inventory-title"><h3>背包</h3><span className="number">{state.slots.filter(Boolean).length} / 24</span></div>
        <div className="inventory-grid">
          {state.slots.map((stack,index)=><ItemSlot key={index} label={stack?`${nameOf(stack.id)}，${stack.amount}`:`空物品格 ${index+1}`}
            title="" data-inspect-item={stack?.id} data-drop-slot={stack?index:undefined} count={stack?.amount} aria-pressed={from===index} draggable={!!stack}
            onDragStart={event=>{event.dataTransfer.setData('text/plain',String(index));setFrom(index);}}
            onDragEnd={()=>setFrom(null)} onDragOver={event=>event.preventDefault()}
            onDrop={event=>{event.preventDefault();if(from!==null) transfer(from,index);}}
            onClick={()=>from!==null?transfer(from,index):stack&&setFrom(index)}>
            {stack?<ItemArt id={stack.id}/>:<span className="empty-dot"/>}
          </ItemSlot>)}
        </div>
        <label className="split"><input type="checkbox" checked={split} onChange={event=>setSplit(event.target.checked)}/>移动一半物品</label>
        <p className="muted inventory-help">拖动或依次点选物品格移动物资。</p>
        <div className="inventory-item-actions">
          {build&&selectedStack&&isBuildItem(selectedStack.id)&&
            <Button onClick={()=>build(selectedStack.id)}><Hammer size={14}/>用于建造</Button>}
          {from!==null&&state.slots[from]&&<Button aria-keyshortcuts="R" data-inspect-item={state.slots[from]!.id} onClick={event=>inspect(event.currentTarget)}>
            <BookOpen size={14}/>查看配方 <kbd aria-hidden="true">R</kbd>
          </Button>}
          <Button disabled={from===null||!state.slots[from]} aria-keyshortcuts="Q" data-drop-slot={from??undefined}
            onClick={()=>{if(from!==null) discard(from,false);}}>丢弃 1 个 <kbd aria-hidden="true">Q</kbd></Button>
          <Button disabled={from===null||!state.slots[from]} aria-keyshortcuts="Shift+Q" data-drop-slot={from??undefined}
            onClick={()=>{if(from!==null) discard(from,true);}}>丢弃整组 <kbd aria-hidden="true">Shift+Q</kbd></Button>
        </div>
      </section>
      <section className="recipe-section">
        <div className="inventory-title"><h3>手工工作台</h3>
          <span className="number">{visible.filter(entry=>complete(entry.inputs)).length} / {visible.length} 可制造</span>
        </div>
        <div className="search-row"><label className="search"><Search size={15}/>
          <input ref={search} type="search" placeholder="搜索配方" aria-label="搜索配方" aria-keyshortcuts="/" value={query} onChange={event=>setQuery(event.target.value)}/>
          <kbd>/</kbd></label>
          <Button aria-label="仅看收藏" aria-pressed={onlyFavorites} onClick={()=>setOnlyFavorites(!onlyFavorites)}><Star size={15}/></Button>
        </div>
        <div className="workbench-recipes" role="group" aria-label="手工配方">
          {visible.map(entry=>{
            const id=Object.keys(entry.outputs)[0];
            const available=complete(entry.inputs);
            return <ItemSlot key={entry.id} className={available?'':'recipe-missing'}
              label={`${nameOf(id)} · ${available?'可制造':'缺少材料'}`} title="" count={entry.outputs[id]}
              aria-pressed={recipe?.id===entry.id} data-inspect-item={id} onClick={()=>setSelection(entry.id)}
              onKeyDown={event=>{
                if(event.key!=='Enter'||recipe?.id!==entry.id) return;
                event.preventDefault();
                if(!event.repeat&&available&&!queueFull) send({action:'craft',recipeId:entry.id,amount});
              }}>
              <ItemArt id={id}/>
            </ItemSlot>;
          })}
        </div>
        {recipe&&product?<>
          <div className="recipe-heading"><h4>{nameOf(product)}</h4>
            <Button aria-label="查看当前物品配方" aria-keyshortcuts="R" data-inspect-item={product} onClick={event=>inspect(event.currentTarget)}><BookOpen size={14}/>配方 <kbd>R</kbd></Button>
            <Button aria-label="收藏当前配方" aria-pressed={favorites.includes(recipe.id)} onClick={()=>setFavorites(favorites.includes(recipe.id)?favorites.filter(id=>id!==recipe.id):[...favorites,recipe.id])}><Star size={15}/></Button>
          </div>
          <div className="recipe-preview">
            <div className="ingredient-list">{Object.entries(recipe.inputs).map(([id,n])=>{
              const required=n*amount;
              const deficit=Math.max(0,required-owned(id));
              return <Button key={id} className={deficit?'ingredient error':'ingredient'} data-inspect-item={id}
                onClick={event=>inspect(event.currentTarget)}><ItemArt id={id}/><span>{nameOf(id)} ×{required}</span>
                {deficit>0&&<small>缺 {deficit}</small>}</Button>;
            })}</div>
            <ArrowRight size={16}/>
            <div className="ingredient-list">{Object.entries(recipe.outputs).map(([id,n])=>
              <Button key={id} className="ingredient" data-inspect-item={id} onClick={event=>inspect(event.currentTarget)}>
                <ItemArt id={id}/><span>{nameOf(id)} ×{n*amount}</span>
              </Button>)}</div>
          </div>
          <div className="craft-controls"><label>批量 <input type="number" min="1" max="99" value={amount}
            onChange={event=>setAmount(Math.max(1,Math.min(99,Math.trunc(Number(event.target.value))||1)))}/></label>
            <span className="number muted">{recipe.seconds*amount} s</span>
            <Button className="primary craft-button" aria-keyshortcuts="Enter" aria-label={missing?'材料不足':queueFull?'队列已满':'开始制造'}
              disabled={missing||queueFull} onClick={()=>send({action:'craft',recipeId:recipe.id,amount})}>
              {missing?'材料不足':queueFull?'队列已满':<>开始制造 <kbd>Enter</kbd></>}
            </Button>
          </div>
        </>:<p className="empty-state">没有符合条件的配方。</p>}
      </section>
    </div>
    <div className="queue-strip"><strong>制造队列</strong>
      {state.queue.length===0?<span className="muted">队列空闲</span>:state.queue.map((job,index)=>{
        const item=Object.keys(recipes.get(job.recipeId)!.outputs)[0];
        return <button type="button" key={job.id} className="queue-job ie-button" data-inspect-item={item}
          onClick={event=>inspect(event.currentTarget)}><ItemArt id={item}/>{nameOf(item)} ×{job.amount}
          <span className="number muted">{job.left===0?'等待背包空间':index===0?`${Math.ceil(job.left/TICK_RATE)} s`:'等待中'}</span></button>;
      })}
      <span className="workbench-keys"><kbd>R</kbd> 物品配方 <kbd>Esc</kbd> 关闭</span>
    </div>
    {inspected&&inspectedId&&<ItemTooltip itemId={inspectedId} anchor={inspected} owned={owned(inspectedId)} dismiss={dismiss}/>}
  </div>;
}

export function Statistics({state}:{state:Snapshot}) {
  const [range,setRange]=useState(60);
  const [query,setQuery]=useState('');
  const [sector,setSector]=useState('all');
  const buckets = new Map<string,{made:number;used:number}>();
  for(const event of state.production) {
    if (event.tick < state.tick-range*TICK_RATE || (sector!=='all'&&sector!==(event.source??'hand')) || !nameOf(event.item).includes(query)) continue;
    const total=buckets.get(event.item)??{made:0,used:0};
    buckets.set(event.item,{made:total.made+event.made,used:total.used+event.used});
  }
  return <div className="wide-panel">
    <div className="panel-kicker">实际制造事件 · 件</div>
    <div className="filters"><label>时间范围 <select value={range} onChange={event=>setRange(Number(event.target.value))}><option value={60}>最近 1 分钟</option><option value={300}>最近 5 分钟</option><option value={600}>最近 10 分钟</option></select></label>
      <label>区域 <select value={sector} onChange={event=>setSector(event.target.value)}><option value="all">全工区</option><option value="hand">手工工作台</option><option value="plant">工业设施</option></select></label>
      <label className="search"><Search size={15}/><input placeholder="搜索物品" aria-label="搜索统计物品" value={query} onChange={event=>setQuery(event.target.value)}/></label></div>
    <table className="data-table"><thead><tr><th>物品</th><th>产出</th><th>消耗</th><th>净变化</th></tr></thead><tbody>
      {[...buckets].map(([id,{made,used}])=><tr key={id}><th scope="row"><ItemArt id={id}/>{nameOf(id)}</th><td>{made}</td><td>{used}</td><td className={made>=used?'positive':'error'}>{made>=used?'+':''}{made-used}</td></tr>)}
      {!buckets.size && <tr><td colSpan={4} className="empty-state">所选范围暂无生产事件。</td></tr>}
    </tbody></table>
  </div>;
}
