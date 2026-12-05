import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Box, ChartNoAxesCombined, Compass, Crosshair, Factory, Grid2X2, Hammer, Pickaxe, Save, Archive, UserRound, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { machines,nameOf } from '@ie/content';
import { Button, GameWindow, Meter } from '@ie/ui-kit';
import { CHUNK_SIZE, createWorld, DEFAULT_WORLD_SEED, MAX_CHUNK, MIN_CHUNK, WORLD_GENERATOR_VERSION } from '@ie/world';
import type { ResourceKind } from '@ie/world';
import { applyResourceChange,containsTile,externalPort,facilitySize,inputStore,isLinkItem,linkKinds,playerTile,UNITS_PER_TILE } from '@ie/simulation';
import type { Facility } from '@ie/simulation';
import { SurveyCanvas } from './SurveyCanvas.js';
import type { RemoteOptions } from './remote-expedition.js';
import { useExplorer } from './useExplorer.js';
import { resourceColors, terrainColors, terrainLabels } from './survey-art.js';
import { Inventory,Statistics } from './panels.js';
import { InfrastructurePanel,infrastructureKeys,sections } from './InfrastructurePanel.js';
import { buildChoices,BuildPanel,directions } from './PrimitivePanel.js';
import { facilityStatus, MachinePanel } from './MachinePanel.js';
import { useWorkshopAudio } from './workshop-audio.js';
import './survey.css';

const stockText=(stock:Record<string,number>)=>Object.entries(stock).map(([id,n])=>`${nameOf(id)} × ${n}`).join('、')||'空';
const tileKey=(x:number,y:number)=>`${x},${y}`;
const saveLabels={ready:'尚未保存',saving:'正在保存',saved:'已保存',conflict:'存档已在其他标签页更新',error:'保存失败',remote:'服务端权威',connecting:'连接服务器'};
const notices:Record<string,string>={REMOTE_OK:'服务器已确认',OK:'操作完成，已保存',OUT_OF_RANGE:'请靠近操作目标',INSUFFICIENT:'物资或资源不足',
  TERRAIN_BLOCKED:'设备占地碰到水面、树木或地图边界，请换一处空地。',
  FOOTPRINT_OCCUPIED:'设备占地覆盖其他设备、轨道或出生点，请换一处空地。',
  PLAYER_IN_FOOTPRINT:'有角色站在设备占地内，请先让开。',
  RECIPE_RUNNING:'设备正在处理本批原料，请等生产完成。',
  INPUT_FULL:'输入缓存放不下这么多，请减少装入数量。',
  BACKPACK_FULL:'背包放不下本次取出的物资，请先腾出空间。',
  STATION_CONNECTED:'车站已接入铁路，当前无法拆除。',
  DEVICE_DESTROYED:'围墙已损毁，可拆除后拾取并重新放置。',
  CONFLICT:'当前游戏状态下无法执行此操作',SAVE_FAILED:'操作变更尚未保存，请检查存档状态',RATE_LIMIT:'当前会话操作次数已达上限',NO_PERMISSION:'缺少操作权限或所需工具',INVALID:'当前操作不可用'};
const controlSections=[
  ['world','世界',Compass],['player','角色',UserRound],['tile','地块',Crosshair],['build','建造',Hammer],
] as const;
type ControlSection=(typeof controlSections)[number][0];
const tileSteps={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as const;
const linkSteps=[tileSteps.ArrowUp,tileSteps.ArrowRight,tileSteps.ArrowDown,tileSteps.ArrowLeft];
const portKinds:Record<string,string>={item:'物品',liquid:'液体',gas:'气体',heat:'热力',power:'电力'};
const integerText=(value:number)=>String(value).replace('-','−');

function parseSeed(text:string) {
  if (!/^\d{1,10}$/.test(text)) return null;
  const seed=Number(text);
  return seed<=0xffffffff?seed:null;
}

export function SurveyPage() {
  const [seed,setSeed]=useState(()=>parseSeed(new URLSearchParams(location.search).get('world')??'')??DEFAULT_WORLD_SEED);
  const [input,setInput]=useState(String(seed));
  const [origin,setOrigin]=useState({x:-1,y:-1});
  const [selected,setSelected]=useState({x:0,y:0});
  const [operationTile,setOperationTile]=useState({x:0,y:0});
  const [buildRotation,setBuildRotation]=useState(0);
  const placeButton=useRef<HTMLButtonElement>(null);
  const [buildItem,setBuildItem]=useState('');
  const [openMachineId,setOpenMachineId]=useState<string|null>(null);
  const mapSection=useRef<HTMLElement>(null);
  const [grid,setGrid]=useState(true);
  const [control,setControl]=useState<ControlSection|null>('tile');
  const [walking,setWalking]=useState(false);
  const [inventoryOpen,setInventoryOpen]=useState(false);
  const [systemsOpen,setSystemsOpen]=useState(false);
  const [statsOpen,setStatsOpen]=useState(false);
  const [activeSystem,setActiveSystem]=useState<(typeof sections)[number][0]>('rail');
  const [remote,setRemote]=useState<RemoteOptions|null>(null);
  const [address,setAddress]=useState('ws://127.0.0.1:8080');
  const [token,setToken]=useState('');
  const leaveWorld=()=>{
    setWalking(false);
    setControl('world');
    setInventoryOpen(false);
    setOpenMachineId(null);
    setSystemsOpen(false);
    setStatsOpen(false);
    setRemote(null);
  };
  const {player,failed,inventory,changes,save,notice,commands,snapshot,worldVersion,identity,peers}=useExplorer(seed,walking,leaveWorld,remote);
  const sound=useWorkshopAudio(snapshot,notice);
  const standing=player ? playerTile(player) : null;
  const world=useMemo(()=>createWorld(identity?.seed??seed,worldVersion),[seed,worldVersion,identity?.seed]);
  const anchor=(coordinate:number)=>Math.max(MIN_CHUNK,Math.min(MAX_CHUNK-1,Math.floor((coordinate-CHUNK_SIZE/2)/CHUNK_SIZE)));
  const cx=standing?anchor(standing.x):origin.x;
  const cy=standing?anchor(standing.y):origin.y;
  const baseChunks=useMemo(()=>[world.chunk(cx,cy),world.chunk(cx+1,cy),world.chunk(cx,cy+1),world.chunk(cx+1,cy+1)],[world,cx,cy]);
  const edits=useMemo(()=>new Map((changes??[]).map(change=>[tileKey(change.x,change.y),change])),[changes]);
  const chunks=useMemo(()=>edits.size?baseChunks.map(chunk=>({...chunk,tiles:chunk.tiles.map((tile,index)=>
    applyResourceChange(tile,edits.get(tileKey(chunk.cx*CHUNK_SIZE+index%CHUNK_SIZE,chunk.cy*CHUNK_SIZE+Math.floor(index/CHUNK_SIZE))))
  )})):baseChunks,[baseChunks,edits]);
  const tile=applyResourceChange(world.tile(selected.x,selected.y),edits.get(tileKey(selected.x,selected.y)));
  const selectedFacility=snapshot?.facilities?.find(f=>containsTile(f,selected.x,selected.y));
  const operationFacility=snapshot?.facilities?.find(f=>containsTile(f,operationTile.x,operationTile.y));
  const available=snapshot?buildChoices(snapshot):[];
  const choice=available.includes(buildItem)?buildItem:available[0]??'';
  const buildActive=walking&&control==='build'&&!!choice;
  const layer=buildActive&&isLinkItem(choice)?linkKinds[choice]:null;
  const nearbyPorts=layer?(snapshot?.facilities??[]).flatMap(facility=>(machines.get(facility.kind)?.ports??[]).flatMap(port=>{
    if(port.kind!==(layer==='smart'?'item':layer)) return [];
    const position=externalPort(facility,port);
    if(Math.abs(position.x-operationTile.x)+Math.abs(position.y-operationTile.y)>5) return [];
    const direction=port.direction==='in'?'输入':port.direction==='out'?'输出':'双向';
    return [{...position,kind:port.kind,direction:port.direction,label:`${nameOf(facility.kind)} · ${portKinds[port.kind]}${direction} · ${position.x}, ${position.y}`}];
  })): [];
  const buildPreview=buildActive?{
    ...operationTile,...facilitySize(choice,buildRotation),
    arrow:layer&&layer!=='power'&&layer!=='smart'?directions[buildRotation]:undefined,
  }:undefined;
  const openMachine=snapshot?.facilities?.find(f=>f.id===openMachineId);
  const machineOpen=!!openMachine;
  useEffect(()=>{
    if(!walking) return;
    // Let focused windows and recipe pages handle Escape before the map fallback.
    const handleEscape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey) return;
      if(machineOpen) setOpenMachineId(null);
      else if(inventoryOpen) setInventoryOpen(false);
      else if(statsOpen) setStatsOpen(false);
      else if(systemsOpen) setSystemsOpen(false);
      else if(control!==null) setControl(null);
      else return;
      event.preventDefault();
      mapSection.current?.focus({preventScroll:true});
    };
    document.addEventListener('keydown',handleEscape);
    return ()=>document.removeEventListener('keydown',handleEscape);
  },[walking,machineOpen,inventoryOpen,statsOpen,systemsOpen,control]);
  const selectedLinks=snapshot?.links?.filter(link=>link.x===selected.x&&link.y===selected.y)??[];
  const saveFailed=save==='conflict'||save==='error';
  const selectedDrop=snapshot?.drops?.find(drop=>drop.x===selected.x&&drop.y===selected.y);
  const canAct=!!player&&!saveFailed&&save!=='saving';
  const canGather=canAct&&!!tile.resource&&!selectedFacility;
  const isNear=(facility:Facility,radius:number)=>!!player&&
    Math.hypot(player.x/UNITS_PER_TILE-facility.x-.5,player.y/UNITS_PER_TILE-facility.y-.5)<=radius;
  const canOpen=(facility:Facility)=>!!player&&(facility.kind!=='workbench'||(facility.enabled&&isNear(facility,2)));
  const openFacility=(facility:Facility,configure=false)=>{
    if(configure?!player:!canOpen(facility)) return;
    const handcraft=facility.kind==='workbench'&&!configure;
    setSystemsOpen(false);
    setStatsOpen(false);
    setControl('tile');
    setInventoryOpen(handcraft);
    setOpenMachineId(handcraft?null:facility.id);
    mapSection.current?.focus({preventScroll:true});
  };
  const facilityButtons=(facility:Facility)=><>
    <Button disabled={!canOpen(facility)} aria-keyshortcuts="F" onClick={()=>openFacility(facility)}>
      <Hammer size={15}/>{facility.kind==='workbench'?'使用工作台':`打开${nameOf(facility.kind)}`} <kbd aria-hidden="true">F</kbd>
    </Button>
    {facility.kind==='workbench'&&<Button disabled={!player} onClick={()=>openFacility(facility,true)}>配置工作台物流</Button>}
  </>;
  const gatherSelected=()=>{
    if(canGather) commands.current?.send({action:'gather',...selected});
  };
  const nextSeed=parseSeed(input);
  const move=(dx:number,dy:number)=>{
    const x=Math.max(MIN_CHUNK,Math.min(MAX_CHUNK-1,origin.x+dx));
    const y=Math.max(MIN_CHUNK,Math.min(MAX_CHUNK-1,origin.y+dy));
    setOrigin({x,y});
    setSelected(current=>({
      x:Math.min((x+2)*CHUNK_SIZE-1,Math.max(x*CHUNK_SIZE,current.x)),
      y:Math.min((y+2)*CHUNK_SIZE-1,Math.max(y*CHUNK_SIZE,current.y)),
    }));
  };
  const home=()=>{
    setOrigin({x:-1,y:-1});
    setSelected(world.spawn);
  };
  const enterWorld=(connection:RemoteOptions|null)=>{
    setRemote(connection);
    setWalking(true);
    setControl('tile');
    mapSection.current?.focus({preventScroll:true});
  };
  const returnToSurvey=()=>{
    if(!player||failed||saveFailed) leaveWorld();
    else commands.current?.exit();
  };
  const closeWindow=(setOpen:(open:boolean)=>void)=>{
    setOpen(false);
    mapSection.current?.focus({preventScroll:true});
  };
  const closeMachine=()=>{
    setOpenMachineId(null);
    mapSection.current?.focus({preventScroll:true});
  };
  const startBuild=(item?:string)=>{
    if(item) setBuildItem(item);
    setOperationTile(selected);
    setOpenMachineId(null);
    setInventoryOpen(false);
    setControl('build');
    mapSection.current?.focus({preventScroll:true});
  };
  const toggleStats=()=>{
    if(statsOpen) closeWindow(setStatsOpen);
    else setStatsOpen(true);
  };
  const revealTile=()=>setControl(current=>current==='build'?'build':'tile');
  return <main className="survey" onKeyDown={event=>{
    if(!(event.target instanceof HTMLElement)||event.target.closest('input,select,textarea,[contenteditable="true"]')||
      event.altKey||event.ctrlKey||event.metaKey) return;
    const inDialog=!!event.target.closest('[role="dialog"]');
    const step=Object.hasOwn(tileSteps,event.key)?tileSteps[event.key as keyof typeof tileSteps]:undefined;
    if(!inDialog&&step) {
      event.preventDefault();
      const [dx,dy]=step;
      revealTile();
      const target=control==='build'?operationTile:selected;
      const next={
        x:Math.max(cx*CHUNK_SIZE,Math.min((cx+2)*CHUNK_SIZE-1,target.x+dx)),
        y:Math.max(cy*CHUNK_SIZE,Math.min((cy+2)*CHUNK_SIZE-1,target.y+dy)),
      };
      setSelected(next);
      if(control==='build') setOperationTile(next);
      return;
    }
    if(!inDialog&&event.key==='Home') {
      event.preventDefault();
      if(standing) {
        setSelected(standing);
        if(control==='build') setOperationTile(standing);
      }
      else home();
      return;
    }
    if(!walking) return;
    const key=event.key.toLowerCase();
    if(key==='b'&&!inDialog) startBuild();
    if(buildActive&&!inDialog&&!event.repeat&&key==='r'&&choice!=='rail_track') {
      event.preventDefault();
      setBuildRotation(rotation=>(rotation+1)%4);
    }
    if(buildActive&&!inDialog&&key==='enter'&&!event.target.closest('button,a')) {
      event.preventDefault();
      if(!event.repeat) placeButton.current?.click();
    }
    if(key==='tab'&&!inventoryOpen&&!systemsOpen&&!statsOpen&&!openMachine&&!event.target.closest('button,a')) {
      event.preventDefault();setInventoryOpen(true);
    }
    if(key==='f'&&!event.repeat&&!inDialog) {
      if(selectedFacility) openFacility(selectedFacility);
      else gatherSelected();
    }
    if(key==='p'&&!event.repeat&&player) toggleStats();
    const panel=infrastructureKeys[key as keyof typeof infrastructureKeys];
    if(panel) {setActiveSystem(panel);setSystemsOpen(true);}
  }}>
    <header className="survey-top">
      <h1><Factory size={20}/>Forge the Wild</h1>
      <Button className={walking?'':'primary'} onClick={()=>walking?returnToSurvey():enterWorld(null)}>
        {walking?<ArrowLeft size={15}/>:<Compass size={15}/>}
        {walking?'返回勘测':'进入世界'}
      </Button>
      <nav className="survey-tools" aria-label="工区工具">
        {controlSections.filter(([id])=>walking||id==='world'||id==='tile').map(([id,label,Icon])=>
          <Button key={id} aria-controls="survey-controls" aria-pressed={control===id} aria-keyshortcuts={id==='build'?'B':undefined}
            onClick={()=>{
              if(id==='build'&&control!=='build') startBuild();
              else setControl(current=>current===id?null:id);
            }}><Icon size={15}/>{label}{id==='build'&&<kbd aria-hidden="true">B</kbd>}</Button>)}
        {walking&&<>
          <Button disabled={!player} aria-pressed={inventoryOpen} aria-keyshortcuts="Tab" onClick={()=>{setOpenMachineId(null);setInventoryOpen(value=>!value);}}><Archive size={15}/>背包与制造 <kbd aria-hidden="true">Tab</kbd></Button>
          <Button disabled={!player} aria-pressed={statsOpen} aria-keyshortcuts="P" onClick={toggleStats}><ChartNoAxesCombined size={15}/>生产统计 <kbd aria-hidden="true">P</kbd></Button>
          <Button disabled={!player} aria-pressed={systemsOpen} onClick={()=>setSystemsOpen(value=>!value)}><Box size={15}/>工区管理</Button>
          <Button aria-pressed={sound.enabled} disabled={sound.unavailable} onClick={()=>void sound.toggle()}><Volume2 size={15}/>音效</Button>
        </>}
      </nav>
    </header>
    <div className="survey-layout">
      <section ref={mapSection} tabIndex={-1} className="survey-map" aria-label={walking?"工区地图":"区块预览"}>
        <div className="panel-heading hud-panel">
          <span><Compass size={15}/>{walking?"工区地图":"区块预览"}</span>
          <output className="number" aria-label="当前区块范围">X {integerText(cx)}…{integerText(cx+1)} / Y {integerText(cy)}…{integerText(cy+1)}</output>
        </div>
        <SurveyCanvas chunks={chunks} grid={grid} player={player} facilities={snapshot?.facilities} links={snapshot?.links} railway={snapshot?.railway} defense={snapshot?.defense} drops={snapshot?.drops} peers={peers} selected={selected} buildPreview={buildPreview} ports={nearbyPorts} onTile={(x,y,activate)=>{
          setSelected(current=>current.x===x&&current.y===y?current:{x,y});
          if(activate&&control==='build') setOperationTile({x,y});
        }}/>
        <footer className="survey-map-footer"><span>{walking?<> <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> 移动 · <kbd>Shift</kbd> 疾跑</>:"每区块 32 × 32 格"}</span><span><kbd>↑↓←→</kbd> 选格 · <kbd>Home</kbd> {walking?'脚下':'归位'}{walking&&<> · <kbd>F</kbd> 采集 / 交互 · <kbd>B</kbd> 建造</>}</span></footer>
      </section>
      <aside id="survey-controls" className="survey-controls hud-panel" aria-label="勘测控制" hidden={control===null}>
        <section className="survey-control-section" hidden={control!=='world'}>
          <h2>世界设置 <span className="survey-version number">生成器 V{worldVersion??WORLD_GENERATOR_VERSION}</span></h2>
          <form onSubmit={event=>{
            event.preventDefault();
            if (walking || nextSeed===null) return;
            setSeed(nextSeed);
            setInput(String(nextSeed));
            const url=new URL(location.href);
            url.searchParams.set('world',String(nextSeed));
            history.replaceState(null,'',url);
            home();
          }}>
            <label htmlFor="survey-seed">世界种子</label>
            <div className="survey-form"><input id="survey-seed" className="number" inputMode="numeric" value={input} onChange={event=>setInput(event.target.value)}/><Button className="primary" type="submit" aria-keyshortcuts="Enter" disabled={walking || nextSeed===null}>应用种子 <kbd aria-hidden="true">Enter</kbd></Button></div>
            {nextSeed===null&&<p className="error" role="status">请输入 0 到 4294967295 的整数。</p>}
          </form>
          {!walking&&<div className="survey-nav">
            <Button aria-label="向西一块" disabled={origin.x===MIN_CHUNK} onClick={()=>move(-1,0)}><ArrowLeft size={16}/></Button>
            <Button aria-label="向北一块" disabled={origin.y===MIN_CHUNK} onClick={()=>move(0,-1)}><ArrowUp size={16}/></Button>
            <Button aria-label="向南一块" disabled={origin.y===MAX_CHUNK-1} onClick={()=>move(0,1)}><ArrowDown size={16}/></Button>
            <Button aria-label="向东一块" disabled={origin.x===MAX_CHUNK-1} onClick={()=>move(1,0)}><ArrowRight size={16}/></Button>
            <Button aria-label="返回出生点" aria-keyshortcuts="Home" onClick={home}><Crosshair size={16}/>归位 <kbd aria-hidden="true">Home</kbd></Button>
          </div>}
          <div className="survey-actions">
            <Button aria-pressed={grid} onClick={()=>setGrid(!grid)}><Grid2X2 size={15}/>区块边界</Button>
          </div>
          {!walking&&<details className="survey-line-settings"><summary>多人连接</summary>
            <form onSubmit={event=>{
              event.preventDefault();
              if(/^wss?:\/\//.test(address)&&token) {enterWorld({address,token});setToken('');}
            }}>
              <label>服务器 <input type="url" aria-label="多人服务器" value={address} onChange={e=>setAddress(e.target.value)}/></label>
              <label>访问令牌 <input type="password" aria-label="访问令牌" value={token} onChange={e=>setToken(e.target.value)}/></label>
              <Button type="submit" disabled={!token}>连接工区</Button>
            </form>
          </details>}
        </section>
        {walking&&<section className="survey-control-section" hidden={control!=='player'}>
          <h2>角色状态</h2>
          {failed?<p className="error" role="alert">{remote?'连接失败，请检查服务器、令牌和内容版本。':'无法载入此世界的本地存档。'}</p>:standing&&player?<dl className="survey-data">
            <div><dt>角色地块</dt><dd className="number" aria-label="角色地块">{standing.x}, {standing.y}</dd></div>
            <div><dt>移动状态</dt><dd aria-label="移动状态">{player.blocked?'受阻':player.sprinting?'疾跑':player.moving?'步行':'静止'}</dd></div>
            {identity&&<div><dt>工务队</dt><dd>{identity.teamId} · {Object.keys(peers).length+1} 人</dd></div>}
            <div><dt>存档状态</dt><dd aria-label="存档状态" className={saveFailed?'error':undefined}>{saveLabels[save]}</dd></div>
          </dl>:<span role="status">正在载入世界</span>}
          {snapshot?.survival&&<div className="survey-survival">
            {Object.entries({生命:snapshot.survival.health,饥饿:snapshot.survival.hunger,氧气:snapshot.survival.oxygen}).map(([label,value])=>
              <div key={label}><span>{label}</span><Meter label={label} value={value}/><span className="number">{value}</span></div>)}
          </div>}
          {player&&<div className="survey-actions"><Button disabled={saveFailed||!snapshot?.survival||snapshot.survival.hunger===100||!(inventory.food||inventory.berries)} onClick={()=>commands.current?.send({action:'eat'})}>进食</Button>
          {!remote&&<Button disabled={saveFailed||save==='saving'} onClick={()=>commands.current?.save()}><Save size={15}/>保存进度</Button>}</div>}
        </section>}
        <section className="survey-control-section" hidden={control!=='tile'}>
          <h2>{selectedFacility?nameOf(selectedFacility.kind):'地块检查'}</h2>
          <dl className="survey-data">
            <div><dt>地图坐标</dt><dd className="number" aria-label="所选坐标">{selected.x}, {selected.y}</dd></div>
            <div><dt>地形</dt><dd>{terrainLabels[tile.terrain]}</dd></div>
            <div><dt>资源</dt><dd aria-label="所选资源">{tile.resource?`${nameOf(tile.resource.kind)} × ${tile.resource.amount}`:'无'}</dd></div>
          </dl>
          {selectedFacility&&<dl className="survey-data survey-selection-details">
            <div><dt>设备状态</dt><dd>{facilityStatus(selectedFacility,snapshot?.defense?.health[selectedFacility.id])}</dd></div>
            {selectedFacility.powerPPM!==undefined&&selectedFacility.powerPPM<1000&&
              <div><dt>供电</dt><dd className="number">{selectedFacility.powerPPM/10}%</dd></div>}
            <div><dt>{selectedFacility.kind==='rail_station'?'待发':selectedFacility.kind==='warehouse'?'库存':'输入'}</dt><dd>{stockText(inputStore(selectedFacility))}</dd></div>
            {(selectedFacility.kind!=='warehouse')&&
              <div><dt>{selectedFacility.kind==='rail_station'?'到货':'输出'}</dt>
                <dd>{stockText(selectedFacility.kind==='rail_station'?selectedFacility.input:selectedFacility.output)}</dd></div>}
          </dl>}
          {!!selectedLinks.length&&<dl className="survey-data survey-selection-details">
            {selectedLinks.map(link=>{
              const network=linkKinds[link.item];
              const directed=network!=='power'&&network!=='smart';
              const [dx,dy]=linkSteps[link.rotation];
              return <div key={link.item}>
                <dt>{nameOf(link.item)}</dt>
                <dd>{directed&&<div className="number">{directions[link.rotation]} {link.x+dx}, {link.y+dy}</div>}
                  {network!=='power'&&stockText(link.stock)}</dd>
              </div>;
            })}
          </dl>}
          {walking&&selectedDrop&&<dl className="survey-data survey-selection-details">
            <div><dt>地面物资</dt><dd aria-label="地面物资">{stockText(selectedDrop.stock)}</dd></div>
          </dl>}
          {walking&&<div className="survey-actions">
            {selectedFacility?facilityButtons(selectedFacility):
              <Button disabled={!canGather} aria-keyshortcuts="F" onClick={gatherSelected}><Pickaxe size={15}/>采集所选地块 <kbd aria-hidden="true">F</kbd></Button>}
            <Button disabled={!standing} aria-keyshortcuts="Home" onClick={()=>{if(standing) setSelected(standing);}}>选中脚下 <kbd aria-hidden="true">Home</kbd></Button>
          </div>}
        </section>
        {walking&&snapshot&&<div hidden={control!=='build'}>
          <div className="survey-operation-target">操作地块 <span className="number">{operationTile.x}, {operationTile.y}</span></div>
          <BuildPanel state={snapshot} tile={operationTile} occupied={!!operationFacility} available={available} choice={choice} select={setBuildItem}
            rotation={buildRotation} rotate={()=>setBuildRotation(rotation=>(rotation+1)%4)} placeButton={placeButton}
            connections={nearbyPorts.map(port=>port.label)}
            send={action=>{
              commands.current?.send(action);
              if(action.action==='place'||action.action==='linkBuild'||action.action==='railBuild') mapSection.current?.focus({preventScroll:true});
            }} disabled={saveFailed||save==='saving'}/>
          {operationFacility&&<div className="survey-control-section"><div className="survey-actions">{facilityButtons(operationFacility)}</div></div>}
        </div>}
        {!walking&&<section className="survey-control-section" hidden={control!=='world'}>
          <h2>地形与资源</h2>
          <ul className="survey-legend">
            {Object.entries(terrainLabels).map(([key,label])=><li key={key}><i style={{background:terrainColors[key as keyof typeof terrainColors][0]}}/>{label}</li>)}
          </ul>
          <ul className="survey-legend resources">
            <li><i style={{background:'#f3cf87'}}/>出生点</li>
            {(Object.keys(resourceColors) as ResourceKind[]).map(key=><li key={key}><i style={{background:resourceColors[key][1]}}/>{nameOf(key)}</li>)}
          </ul>
        </section>}
      </aside>
      {walking&&notice&&<div className={notice==='OK'||notice==='REMOTE_OK'?'survey-feedback hud-panel':'survey-feedback hud-panel error'}
        role="status">{notice==='OK'?'采集或操作完成，已保存':notices[notice]??'无法执行'}</div>}
    </div>
    {walking&&systemsOpen&&snapshot&&<InfrastructurePanel section={activeSystem} onSectionChange={setActiveSystem} state={snapshot} tile={selected}
      send={action=>commands.current?.send(action)} close={()=>closeWindow(setSystemsOpen)} teamId={identity?.teamId} peers={Object.keys(peers)}/>}
    {walking&&statsOpen&&snapshot&&<GameWindow title="工区生产统计" icon={<Archive size={16}/>} windowKey="expedition-statistics" close={()=>closeWindow(setStatsOpen)}>
      <Statistics state={snapshot}/>
    </GameWindow>}
    {walking&&inventoryOpen&&snapshot&&<GameWindow title="背包与制造" icon={<Archive size={16}/>} windowKey="expedition-inventory" close={()=>closeWindow(setInventoryOpen)}>
      <Inventory state={snapshot} send={action=>commands.current?.send(action)} build={startBuild}/>
    </GameWindow>}
    {walking&&openMachine&&snapshot&&<GameWindow title={nameOf(openMachine.kind)} icon={<Factory size={16}/>} windowKey="expedition-machine" close={closeMachine} defaultWidth={640}>
      <MachinePanel key={openMachine.id} state={snapshot} facility={openMachine} nearby={isNear(openMachine,4)} disabled={saveFailed||save==='saving'} send={action=>commands.current?.send(action)}/>
    </GameWindow>}
  </main>;
}
