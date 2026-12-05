import { useId,useState } from 'react';
import { items,machines,nameOf,recipes } from '@ie/content';
import { Button,Meter } from '@ie/ui-kit';
import type { Action } from '@ie/protocol';
import { acceptsMaterial,BUFFER_LIMIT,externalPort,hasDurability,inputStore,linkKinds,WALL_DURABILITY } from '@ie/simulation';
import type { Facility,Snapshot } from '@ie/simulation';
import { ItemArt } from './pixel-items.js';

const heatFor=(level:number)=>['','heat_low','heat_medium','heat_high'][level];
const portNames:Record<string,string>={item:'物品',liquid:'液体',gas:'气体',power:'电力',heat:'热力'};
const sides=['north','east','south','west'];
const compass=['北','东','南','西'];
const itemCounts=(stock:Record<string,number>)=>Object.entries(stock).map(([id,count])=>`${nameOf(id)} × ${count}`).join('、');

function SupplyControls({id,limit,batch,locked,load}:{
  id:string;limit:number;batch:number;locked:boolean;load:(amount:number)=>void;
}) {
  const [quantity,setQuantity]=useState<string|null>(null);
  const value=quantity??String(Math.min(batch,limit));
  const amount=Number(value);
  const valid=Number.isSafeInteger(amount)&&amount>=1&&amount<=limit;
  const name=nameOf(id);
  const submit=(count:number)=>{
    load(count);
    setQuantity(null);
  };
  return <form className="machine-load" onSubmit={event=>{event.preventDefault();if(!locked&&valid) submit(amount);}}>
    <input className="number" aria-label={`${name}装入数量`} type="number" inputMode="numeric" min={1} max={limit} step={1}
      value={limit?value:''} placeholder="0" disabled={locked||!limit} onChange={event=>setQuantity(event.target.value)}/>
    <Button type="submit" aria-label={`装入${name}`} disabled={locked||!valid}>装入</Button>
    <Button aria-label={`装满${name}`} disabled={locked||!limit} onClick={()=>submit(limit)}>装满</Button>
    {!!limit&&!valid&&<small>本次最多装入 <span className="number">{limit}</span></small>}
  </form>;
}

export function facilityStatus(facility:Facility,health?:number) {
  if(hasDurability(facility.kind)&&health===0) return '已损毁';
  if(!facility.enabled) return '暂停';
  if((machines.get(facility.kind)?.powerKW??0)>0&&!(facility.powerPPM??0)) return '断电';
  if(facility.job) return '运行中';
  const recipe=recipes.get(facility.recipeId??'');
  if(!recipe) return '可用';
  if(Object.entries(recipe.inputs).some(([id,count])=>(facility.input[id]??0)<count)) return '缺料';
  const heat=heatFor(recipe.heatLevel);
  if(heat&&!(facility.input[heat]??0)) return '缺热';
  if(Object.entries(recipe.outputs).some(([id,count])=>(facility.output[id]??0)+count>BUFFER_LIMIT)) return '产物缓存已满';
  return '待机';
}

export function MachinePanel({state,facility,nearby,disabled,send}:{
  state:Snapshot;facility:Facility;nearby:boolean;disabled:boolean;send:(action:Action)=>void;
}) {
  const recipeLabels=useId();
  const [recipeSearch,setRecipeSearch]=useState('');
  const definition=machines.get(facility.kind);
  const recipe=recipes.get(facility.recipeId??'');
  const choices=definition?.recipes.map(id=>recipes.get(id)!)??[];
  const query=recipeSearch.trim().toLowerCase();
  const shown=choices.filter(option=>Object.keys(option.outputs).some(id=>id.includes(query)||nameOf(id).toLowerCase().includes(query)));
  const incoming=inputStore(facility);
  const output=facility.kind==='rail_station'?facility.input:facility.output;
  const storage=facility.kind==='rail_station'||facility.kind==='warehouse';
  const required={...recipe?.inputs};
  const heat=heatFor(recipe?.heatLevel??0);
  if(heat) required[heat]=1;
  const supply=[...new Set([...Object.keys(required),...Object.keys(incoming),...[...items.keys()].filter(id=>
    acceptsMaterial(facility,id)&&(!storage||!!state.inventory[id]))])];
  const locked=disabled||!nearby;
  const health=state.defense?.health[facility.id];
  const status=facilityStatus(facility,health);
  const destroyed=status==='已损毁';
  const paused=!facility.enabled&&!!facility.job;
  const missing=Object.entries(required).flatMap(([id,amount])=>{
    const deficit=amount-(incoming[id]??0);
    return deficit>0?[id===heat?nameOf(id):`${nameOf(id)} × ${deficit}`]:[];
  });
  const connected=(port:{x:number;y:number;side:string;kind:string})=>{
    const {x,y}=externalPort(facility,port);
    return state.links?.some(link=>link.x===x&&link.y===y&&
      (linkKinds[link.item]===port.kind||(port.kind==='item'&&link.item==='smart_pipe'))&&
      (link.teamId??'local')===(facility.teamId??'local'));
  };
  const missingPowerLink=definition?.ports.some(port=>port.kind==='power'&&!connected(port));
  const transfer=(action:'supply'|'unload'|'withdraw',itemId:string,amount:number)=>{
    send({action,entityId:facility.id,itemId,amount});
  };

  return <div className="machine-console">
    <header className="machine-summary">
      <div className="machine-overview">
        <div className="machine-icon"><ItemArt id={facility.kind}/></div>
        <div><div className="machine-status" aria-label="设备状态">{status}</div>
          <span className="number">{facility.x}, {facility.y} · {facility.rotation*90}°</span></div>
        {definition?.powerKW?<span>供电 <strong className="number">{(facility.powerPPM??0)/10}%</strong></span>:null}
        {facility.energyMJ!==undefined&&<span>储能 <strong className="number">{(facility.energyMJ/3600000000).toFixed(2)} kWh</strong></span>}
        {hasDurability(facility.kind)&&<span>耐久 <strong className="number">{health??WALL_DURABILITY}/{WALL_DURABILITY}</strong></span>}
      </div>
      {!nearby&&<p role="status">靠近设备至四格以内可操作。</p>}
      {destroyed&&<p className="machine-fault">围墙已损毁，可拆除后拾取并重新放置。</p>}
      {status==='断电'&&<p>{missingPowerLink?'电力端口未接电缆。':'电缆已接入，请查看电网和发电设备的供能状态。'}</p>}
      {status==='产物缓存已满'&&<p>取出产物或接通输出管线后会恢复生产。</p>}
      {!!choices.length&&<div className="machine-production">
        <div className="machine-recipe-heading">
          <h3>生产配方</h3>
          {choices.length>9&&<input type="search" aria-label="搜索设备配方" placeholder="搜索产物"
            value={recipeSearch} onChange={event=>setRecipeSearch(event.target.value)}/>}
        </div>
        <div className="machine-recipe-grid" role="group" aria-label="设备配方">
          {shown.map(option=>{
            const label=itemCounts(option.outputs);
            const selected=facility.recipeId===option.id;
            const ingredients=`${itemCounts(option.inputs)}${option.heatLevel?`、${nameOf(heatFor(option.heatLevel))}`:''}`;
            return <Button key={option.id} aria-pressed={selected} aria-label={label}
              aria-describedby={`${recipeLabels}-${option.id}`} disabled={locked||destroyed||!!facility.job}
              onClick={()=>{if(!selected) send({action:'setRecipe',entityId:facility.id,recipeId:option.id});}}>
              <ItemArt id={Object.keys(option.outputs)[0]}/><span><strong>{label}</strong><small id={`${recipeLabels}-${option.id}`}>{ingredients}</small></span>
            </Button>;
          })}
          {!shown.length&&<p>没有符合搜索的配方。</p>}
        </div>
        <Meter label="设备进度" value={facility.job?(1-facility.job.left/facility.job.duration)*100:0}/>
        {!destroyed&&<p>{paused?'本批进度已保留，点击「继续生产」恢复。':facility.job?
          choices.length>1?'本批生产完成后可切换配方。':'正在处理本批原料。':
          status==='缺料'||status==='缺热'?`本批缺少 ${missing.join('、')}`:'启用后，原料和配方所需能源齐备即自动生产。'}</p>}
      </div>}
    </header>
    <div className="machine-stocks">
      <section aria-label="设备输入">
        <h3>{facility.kind==='rail_station'?'待发货物':facility.kind==='warehouse'?'从背包装入':'原料与燃料'}</h3>
        {!supply.length&&<p>当前没有可装入的物资。</p>}
        {supply.map(id=>{
          const stocked=incoming[id]??0;
          const actual=state.inventory[id]??0;
          const needed=required[id];
          const accepted=acceptsMaterial(facility,id);
          const limit=Math.min(actual,BUFFER_LIMIT-stocked);
          return <div className="machine-stock-row" key={id}>
            <ItemArt id={id}/>
            <div><strong>{nameOf(id)}</strong><small>缓存 <span className="number">{stocked}</span>{needed&&<> · 单批 <span className="number">{needed}</span></>} · 背包 <span className="number">{actual}</span></small></div>
            {stocked>0&&facility.kind!=='warehouse'&&<Button disabled={locked} onClick={()=>transfer('withdraw',id,stocked)}>撤回{nameOf(id)}</Button>}
            {accepted&&<SupplyControls id={id} limit={limit} batch={needed??BUFFER_LIMIT} locked={locked||destroyed}
              load={amount=>transfer('supply',id,amount)}/>}
          </div>;
        })}
      </section>
      <section aria-label="设备输出">
        <h3>{facility.kind==='rail_station'?'到货':facility.kind==='warehouse'?'库存':'产物缓存'}</h3>
        {!Object.keys(output).length&&<p>缓存为空。</p>}
        {Object.entries(output).map(([id,amount])=><div className="machine-stock-row" key={id}>
          <ItemArt id={id}/><div><strong>{nameOf(id)}</strong><small className="number">× {amount}</small></div>
          <Button disabled={locked} onClick={()=>transfer('unload',id,amount)}>取出{nameOf(id)}</Button>
        </div>)}
      </section>
    </div>
    {!!definition?.ports.length&&<dl className="machine-ports">
      <dt>连接端口</dt>
      {definition.ports.map((port,index)=>{
        const {x,y}=externalPort(facility,port);
        return <dd key={index}>{compass[(sides.indexOf(port.side)+facility.rotation)%4]} · {portNames[port.kind]??port.kind}{port.direction==='in'?'输入':port.direction==='out'?'输出':'双向'} <span className="number">{x}, {y}</span>{connected(port)?' · 已接管线':''}</dd>;
      })}
    </dl>}
    <footer className="machine-actions">
      <Button className={facility.enabled||destroyed?'':'primary'} disabled={locked||destroyed}
        onClick={()=>send({action:'setEnabled',entityId:facility.id,enabled:!facility.enabled})}>{facility.enabled?'停用':paused&&!destroyed?'继续生产':'启动'}</Button>
      <Button disabled={locked||destroyed||!!facility.job} onClick={()=>send({action:'rotate',entityId:facility.id,rotation:(facility.rotation+1)%4})}>旋转</Button>
      <Button disabled={locked} onClick={()=>send({action:'remove',entityId:facility.id})}>拆除</Button>
    </footer>
  </div>;
}
