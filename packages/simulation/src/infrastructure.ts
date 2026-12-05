import { addRailStation,addRailTrain,placeRailTile,removeRailTile,setRailRoute } from './railway.ts';
import type { Railway, RailStop } from './railway.ts';
import { facilitySize } from './facilities.ts';
import type { Facility } from './facilities.ts';
import type { Action } from '@ie/protocol';

export type RailAction=Extract<Action,{action:'railBuild'|'railRemove'|'railDock'|'trainBuild'|'trainRoute'}>;

export function dockStation(railway:Railway,facility:Facility,x:number,y:number) {
  const {width,height}=facilitySize(facility.kind,facility.rotation);
  const dx=Math.max(facility.x-x,x-facility.x-width+1,0);
  const dy=Math.max(facility.y-y,y-facility.y-height+1,0);
  return facility.kind==='rail_station' && dx+dy===1 && addRailStation(railway,{id:facility.id,x,y});
}

export function connectRailStocks(railway:Railway,world:readonly Facility[]) {
  for(const facility of world) {
    if(facility.kind!=='rail_station') continue;
    const dock=railway.stations[facility.id];
    if(dock) {
      dock.input=facility.input;
      dock.output=facility.output;
    }
  }
}

export function railCommand(railway:Railway,action:RailAction,facilities:readonly Facility[]) {
  if(action.action==='railBuild') return placeRailTile(railway,action.x,action.y);
  if(action.action==='railRemove') return removeRailTile(railway,action.x,action.y);
  if(action.action==='railDock') {
    const facility=facilities.find(f=>f.id===action.entityId);
    return !!facility && dockStation(railway,facility,action.x,action.y);
  }
  if(action.action!=='trainBuild' && action.action!=='trainRoute') return false;
  if(action.destination===action.entityId) return false;
  const stops:RailStop[]=[
    {stationId:action.entityId,load:{[action.itemId]:action.amount}},
    {stationId:action.destination,unload:{[action.itemId]:action.amount}},
  ];
  return action.action==='trainBuild'
    ? addRailTrain(railway,{id:action.trainId,stationId:action.entityId,capacity:64,stops})
    : setRailRoute(railway,action.trainId,stops);
}
