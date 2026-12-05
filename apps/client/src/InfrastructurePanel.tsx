import { useState } from 'react';
import { nameOf,items,machines } from '@ie/content';
import { Button, GameWindow } from '@ie/ui-kit';
import { captureBlueprint, encodeBlueprint, getDiplomaticStatus, linkKinds, railSignal } from '@ie/simulation';
import type { Snapshot } from '@ie/simulation';
import type { Action } from '@ie/protocol';
import { IndustrialReference } from './industrial-reference.js';
import { BookOpen, Box, ClipboardList, Shield, TrainFront, Wallet, Zap } from 'lucide-react';

export const sections=[['network','物流与电力',Zap],['rail','铁路',TrainFront],['robot','蓝图与机器人',ClipboardList],['market','贸易与外交',Wallet],['defense','农业与防御',Shield],['reference','工业百科',BookOpen]] as const;
export const infrastructureKeys={n:'network',e:'network',t:'rail',l:'robot'} as const;
const states:Record<string,string>={queued:'待调度',reserved:'材料已预留',blocked:'阻塞',complete:'完成',cancelled:'已取消',
  open:'挂单中',matched:'已成交',expired:'已超时',active:'运输中',neutral:'中立',allied:'同盟',preparing:'准备中',war:'交战',truce:'停战'};
const facilityName=(id:string)=>`工区 ${id}`;

export function InfrastructurePanel({state,tile,send,close,teamId='local',peers=[],section,onSectionChange}:{
  state:Snapshot;tile:{x:number;y:number};send:(action:Action)=>void;close:()=>void;teamId?:string;peers?:string[];
  section:(typeof sections)[number][0];onSectionChange:(section:(typeof sections)[number][0])=>void;
}) {
  const [station,setStation]=useState('');
  const [destination,setDestination]=useState('');
  const [depot,setDepot]=useState('');
  const [item,setItem]=useState('iron_ingot');
  const [train,setTrain]=useState('');
  const [amount,setAmount]=useState(1);
  const [price,setPrice]=useState(12);
  const [buy,setBuy]=useState('');
  const [sell,setSell]=useState('');
  const [other,setOther]=useState('');
  const [side,setSide]=useState<'buy'|'sell'>('sell');
  const [blueprint,setBlueprint]=useState('');
  const [report,setReport]=useState('');
  const [area,setArea]=useState(8);
  const [teamName,setTeamName]=useState('');
  const [teammate,setTeammate]=useState('');
  const [confirmWar,setConfirmWar]=useState(false);
  const {railway,defense,economy,facilities=[],links=[],robots}=state;
  const selectedWall=facilities.find(f=>f.kind==='wall'&&f.x===tile.x&&f.y===tile.y);
  const railFacilities=facilities.filter(f=>f.kind==='rail_station');
  const warehouses=facilities.filter(f=>f.kind==='warehouse');
  const currentStation=railFacilities.some(f=>f.id===station)?station:railFacilities[0]?.id??'';
  const selectedDestination=railFacilities.some(f=>f.id===destination)?destination:railFacilities.find(f=>f.id!==currentStation)?.id??'';
  const selectedDepot=warehouses.some(f=>f.id===depot)?depot:warehouses[0]?.id??'';
  const signal=railway?railSignal(railway,tile.x,tile.y):undefined;
  const teams=Object.values(economy?.teams??{}).filter(team=>team.id!==teamId&&team.id!=='local');
  const targetTeam=teams.some(team=>team.id===other)?other:teams[0]?.id??'';
  const orders=Object.values(economy?.orders??{}).filter(order=>order.status==='open').slice(-40);
  const shipments=Object.values(economy?.shipments??{}).slice(-20);
  const itemPicker=<label>物资 <select aria-label="货运物资" value={item} onChange={event=>setItem(event.target.value)}>
    {[...items.values()].filter(value=>value.kind==='solid'&&!value.id.startsWith('heat_')).map(value=>
      <option value={value.id} key={value.id}>{nameOf(value.id)}</option>)}
  </select></label>;
  const amountPicker=<label>数量 <input aria-label="货运数量" type="number" min={1} max={64} value={amount}
    onChange={event=>setAmount(Math.max(1,Math.min(64,Math.trunc(Number(event.target.value))||1)))}/></label>;
  const stationPicker=(id:string,onChange:(id:string)=>void,label:string)=><label>{label} <select aria-label={label} value={id} onChange={e=>onChange(e.target.value)}>
    <option value="">请选择</option>
    {railFacilities.map(f=><option key={f.id} value={f.id}>{facilityName(f.id)}</option>)}
  </select></label>;
  return <GameWindow title="工区管理" icon={<Box size={15}/>} windowKey="expedition-infrastructure" close={close}>
    <nav className="survey-tabs">{sections.map(([id,label,Icon])=>{
      const keys=Object.entries(infrastructureKeys).filter(([,sectionId])=>sectionId===id).map(([key])=>key.toUpperCase());
      return <Button key={id} aria-pressed={section===id} aria-keyshortcuts={keys.join(' ')||undefined} onClick={()=>onSectionChange(id)}>
        <Icon size={15}/>{label}{keys.map(key=><kbd key={key} aria-hidden="true">{key}</kbd>)}
      </Button>;
    })}</nav>
    <div className="infrastructure-content">
      <p className="muted">所选地块 <span className="number">{tile.x}, {tile.y}</span></p>
      {section==='network'&&<>
        <dl className="survey-data">
          <div><dt>当前工区需求</dt><dd>{facilities.reduce((sum,f)=>sum+(f.enabled?(machines.get(f.kind)?.powerKW??0):0),0)} kW</dd></div>
          <div><dt>有效供电</dt><dd>{facilities.reduce((sum,f)=>sum+(f.enabled?(machines.get(f.kind)?.powerKW??0)*(f.powerPPM??0)/1000:0),0).toFixed(1)} kW</dd></div>
          <div><dt>储能合计</dt><dd>{(facilities.reduce((sum,f)=>sum+(f.energyMJ??0),0)/3600000000).toFixed(2)} kWh</dd></div>
        </dl>
        <table className="compact-table"><thead><tr><th>选中处管线</th><th>图层</th><th>缓冲储量</th><th>流向</th></tr></thead><tbody>
          {links.filter(link=>link.x===tile.x&&link.y===tile.y).map(link=><tr key={link.item}>
            <td>{nameOf(link.item)}</td><td>{linkKinds[link.item]}</td>
            <td>{Object.entries(link.stock).map(([id,n])=>nameOf(id)+' × '+n).join('，')||'空'}</td><td>{['北','东','南','西'][link.rotation]}</td>
          </tr>)}</tbody></table>
      </>}
      {section==='rail'&&railway&&<>
        <div className="survey-form-row">
          <Button disabled={!state.inventory.rail_track||!!signal} onClick={()=>send({action:'railBuild',...tile})}>铺设轨道</Button>
          <Button disabled={signal!=='clear'} onClick={()=>send({action:'railRemove',...tile})}>拆除轨道</Button>
          <span>信号 {signal==='occupied'?'占用':signal==='reserved'?'已预留':signal?'通行':'无轨道'}</span>
        </div>
        <div className="survey-form-row">{stationPicker(currentStation,setStation,'始发站')}
          <Button disabled={!currentStation||!signal||!!railway.stations[currentStation]} onClick={()=>send({action:'railDock',entityId:currentStation,...tile})}>将车站接入所选轨道</Button>
        </div>
        <div className="survey-form-row">{stationPicker(selectedDestination,setDestination,'到达站')}{itemPicker}{amountPicker}</div>
        <div className="survey-form-row">
          <Button disabled={!state.inventory.rail_train||!railway.stations[currentStation]||!railway.stations[selectedDestination]} onClick={()=>send({
            action:'trainBuild',entityId:currentStation,destination:selectedDestination,itemId:item,amount,trainId:`train-${crypto.randomUUID()}`,
          })}>编组货运列车</Button>
          <select aria-label="待调整列车" value={train} onChange={e=>setTrain(e.target.value)}>
            <option value="">选择列车</option>{Object.keys(railway.trains).map(id=><option key={id} value={id}>{id.slice(0,14)}</option>)}
          </select>
          <Button disabled={!train||!railway.stations[currentStation]||!railway.stations[selectedDestination]} onClick={()=>send({
            action:'trainRoute',entityId:currentStation,destination:selectedDestination,itemId:item,amount,trainId:train,
          })}>更新线路</Button>
        </div>
        <table className="compact-table"><thead><tr><th>列车</th><th>位置</th><th>下一站</th><th>在途件数</th></tr></thead><tbody>
          {Object.values(railway.trains).map(t=><tr key={t.id}><td>{t.id.slice(0,14)}</td><td>{t.tile}</td><td>{t.stops[t.stopIndex]?.stationId}</td>
            <td>{Object.values(t.cargo).reduce((a,b)=>a+b,0)+(t.marketLoad??0)}</td></tr>)}
        </tbody></table>
        <h3>到站物资</h3>
        <ul className="survey-event-list">{(state.railEvents??[]).slice(-6).reverse().map(evt=><li key={evt.shipmentId}>{facilityName(evt.stationId)} · {nameOf(evt.item)} × {evt.amount}</li>)}</ul>
      </>}
      {section==='robot'&&railway&&<>
        <div className="survey-form-row">
          <label>保存区边长 <input type="number" min={1} max={64} value={area} onChange={e=>setArea(Math.max(1,Math.min(64,Math.trunc(Number(e.target.value))||1)))}/></label>
          <Button onClick={()=>{
            try {setBlueprint(encodeBlueprint(captureBlueprint({facilities,links,railway},{...tile,width:area,height:area})));setReport('');}
            catch {setReport('无法保存所选布局');}
          }}>导出蓝图</Button>
        </div>
        <textarea aria-label="蓝图 JSON" rows={4} value={blueprint} onChange={e=>setBlueprint(e.target.value)} placeholder="从已选择的区域导出，或粘贴蓝图"/>
        <div className="survey-form-row">
          <label>供料仓库 <select aria-label="供料仓库" value={selectedDepot} onChange={e=>setDepot(e.target.value)}>
            <option value="">请选择</option>{warehouses.map(f=><option key={f.id} value={f.id}>{facilityName(f.id)}</option>)}
          </select></label>
          <Button disabled={!selectedDepot||!blueprint} onClick={()=>send({action:'blueprintPlace',entityId:selectedDepot,blueprint,...tile})}>提交建造</Button>
          <Button disabled={!selectedDepot||!selectedWall} onClick={()=>{
            if(selectedWall) send({action:'robotRepair',entityId:selectedWall.id,depotId:selectedDepot});
          }}>维修围墙</Button>
          <Button disabled={!selectedDepot} onClick={()=>send({action:'robotRemove',entityId:`${tile.x},${tile.y}`,depotId:selectedDepot})}>提交拆除</Button>
        </div>
        {report&&<p role="alert">{report}</p>}
        <table className="compact-table"><thead><tr><th>任务</th><th>状态</th><th>待料 / 原因</th></tr></thead><tbody>
          {Object.values(robots?.jobs??{}).slice(-40).map(job=><tr key={job.id}><td>{job.id}</td><td>{states[job.status]}</td>
            <td>{job.missing?Object.entries(job.missing).map(([id,n])=>`${nameOf(id)} × ${n}`).join('，'):job.reason??'—'}</td></tr>)}
        </tbody></table>
      </>}
      {section==='market'&&economy&&<>
        {teamId!=='local'&&<div className="survey-form-row">
          <Button onClick={()=>send({action:'claim',...tile})}>申领所选领地</Button>
          <label>新队伍 <input aria-label="新队伍 ID" value={teamName} onChange={e=>setTeamName(e.target.value)}/></label>
          <Button disabled={!/^[a-zA-Z0-9_-]{1,80}$/.test(teamName)} onClick={()=>send({action:'teamCreate',teamId:teamName})}>成立队伍</Button>
          <select aria-label="邀请玩家" value={teammate} onChange={e=>setTeammate(e.target.value)}>
            <option value="">选择在线玩家</option>{peers.map(id=><option key={id}>{id}</option>)}
          </select>
          <Button disabled={!teammate} onClick={()=>send({action:'teamInvite',playerId:teammate,role:'member'})}>邀请加入</Button>
          {state.invitations?.map(invite=><Button key={invite.teamId} onClick={()=>send({action:'teamAccept',teamId:invite.teamId})}>接受 {invite.teamId} 的邀请</Button>)}
        </div>}
        <div className="survey-form-row"><strong>队伍余额 <span className="number">{economy.teams[teamId]?.balance??0}</span></strong>
          {stationPicker(currentStation,setStation,'交易车站')}
          <Button disabled={!currentStation||!!economy.stations[currentStation]} onClick={()=>send({action:'tradeRegister',entityId:currentStation,publicDepot:false})}>登记交易站</Button>
          <Button disabled={!currentStation||!!economy.stations[currentStation]} onClick={()=>send({action:'tradeRegister',entityId:currentStation,publicDepot:true})}>设为公共交付站</Button>
        </div>
        <div className="survey-form-row">{itemPicker}{amountPicker}
          <select aria-label="订单方向" value={side} onChange={e=>setSide(e.target.value as 'buy'|'sell')}><option value="sell">出售</option><option value="buy">采购</option></select>
          <label>单价 <input value={price} type="number" min={1} max={100000} onChange={e=>setPrice(Math.max(1,Math.min(100000,Math.trunc(Number(e.target.value))||1)))}/></label>
          <Button disabled={!economy.stations[currentStation]} onClick={()=>send({action:'tradeCreate',entityId:currentStation,side,itemId:item,amount,price})}>发布订单</Button>
        </div>
        <div className="survey-form-row">
          <select aria-label="采购单" value={buy} onChange={e=>setBuy(e.target.value)}><option value="">采购单</option>{orders.filter(o=>o.side==='buy').map(o=>
            <option key={o.id} value={o.id}>{nameOf(o.item)} ×{o.remaining} · {o.unitPrice}</option>)}</select>
          <select aria-label="出售单" value={sell} onChange={e=>setSell(e.target.value)}><option value="">出售单</option>{orders.filter(o=>o.side==='sell').map(o=>
            <option key={o.id} value={o.id}>{nameOf(o.item)} ×{o.remaining} · {o.unitPrice}</option>)}</select>
          <Button disabled={!buy||!sell} onClick={()=>send({action:'tradeMatch',buyId:buy,sellId:sell,amount})}>匹配订单</Button>
        </div>
        <table className="compact-table"><thead><tr><th>运输物资</th><th>起终点</th><th>在途 / 已交付</th><th>状态</th></tr></thead><tbody>
          {shipments.map(s=><tr key={s.id}><td>{nameOf(s.item)}</td><td>{s.originId} → {s.destinationId}</td><td>{s.inTransit} / {s.delivered}</td><td>{states[s.status]}</td></tr>)}
        </tbody></table>
        <ul className="survey-event-list">{orders.filter(o=>o.teamId===teamId).map(o=><li key={o.id}>{nameOf(o.item)} × {o.remaining}
          <Button onClick={()=>send({action:'tradeCancel',orderId:o.id})}>撤单</Button></li>)}</ul>
        {!!teams.length&&<div className="survey-form-row">
          <select aria-label="外交对象" value={targetTeam} onChange={e=>{setOther(e.target.value);setConfirmWar(false);}}>{teams.map(team=>
            <option key={team.id} value={team.id}>{team.id}</option>)}</select>
          <span>{states[getDiplomaticStatus(economy,teamId,targetTeam)]}</span>
          <Button onClick={()=>send({action:'diplomacy',kind:'offerAlliance',teamId:targetTeam})}>申请同盟</Button>
          <Button onClick={()=>{if(confirmWar) {send({action:'diplomacy',kind:'declareWar',teamId:targetTeam});setConfirmWar(false);} else setConfirmWar(true);}}>
            {confirmWar?'确认宣战':'宣战'}
          </Button>
          <Button onClick={()=>send({action:'diplomacy',kind:'offerTruce',teamId:targetTeam})}>提议停战</Button>
          <Button disabled={!selectedWall} onClick={()=>{if(selectedWall) send({action:'attack',entityId:selectedWall.id});}}>攻击所选围墙</Button>
        </div>}
      </>}
      {section==='reference'&&<IndustrialReference/>}
      {section==='defense'&&<dl className="survey-data">
        <div><dt>已发生波次</dt><dd>{defense?.wave??0}</dd></div>
        <div><dt>活动敌对生物</dt><dd>{Object.keys(defense?.creatures??{}).length}</dd></div>
        <div><dt>损坏设施</dt><dd>{Object.keys(defense?.health??{}).length}</dd></div>
        {facilities.filter(f=>f.kind==='farm').map(f=><div key={f.id}><dt>农场 {f.id}</dt><dd>{Math.floor((f.cropTicks??0)/2.4)}% · 供水 {f.input.water??0}</dd></div>)}
      </dl>}
    </div>
  </GameWindow>;
}
