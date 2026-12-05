import { TICK_RATE } from '@ie/protocol';
import { addStock,amountIn,BUFFER_LIMIT,isStock } from './facilities.ts';
import type { Facility } from './facilities.ts';
import { advanceEconomy,createPublicOrder,processFreight } from './economy.ts';
import type { EconomyState } from './economy.ts';
import type { Railway } from './railway.ts';

export function bindTradeStock(economy:EconomyState,facilities:readonly Facility[]) {
  for(const facility of facilities) {
    const station=economy.stations[facility.id];
    if(station) station.stock=facility.output;
  }
}

export function refreshPublicOrders(economy:EconomyState) {
  for(const station of Object.values(economy.stations)) {
    if(station.teamId!==null) continue;
    for(const [item,unitPrice] of [['steel',24],['iron_ingot',12]] as const) {
      if(Object.values(economy.orders).some(order=>order.stationId===station.id&&order.item===item&&order.status==='open')) continue;
      createPublicOrder(economy,{stationId:station.id,item,unitPrice,amount:32,expiresAt:economy.tick+TICK_RATE*60*60});
    }
  }
}

export function stepFreight(economy:EconomyState,railway:Railway,tick:number) {
  advanceEconomy(economy,tick);
  refreshPublicOrders(economy);
  const aboard=new Map<string,number>();
  for(const order of Object.values(economy.shipments)) {
    if(order.carrierId) aboard.set(order.carrierId,(aboard.get(order.carrierId)??0)+order.inTransit);
  }
  for(const train of Object.values(railway.trains)) {
    train.marketLoad=aboard.get(train.id)??0;
    const capacity=Math.max(0,train.capacity-train.marketLoad-Object.values(train.cargo).reduce((a,b)=>a+b,0));
    let free=capacity;
    const route=new Set(train.stops.map(stop=>stop.stationId));
    for(const shipment of Object.values(economy.shipments)) {
      if(shipment.status==='complete'||!route.has(shipment.originId)||!route.has(shipment.destinationId)) continue;
      const origin=railway.stations[shipment.originId],dest=railway.stations[shipment.destinationId];
      if(!origin||!dest) continue;
      const atOrigin=train.tile===`${origin.x},${origin.y}`;
      const atDestination=train.tile===`${dest.x},${dest.y}`;
      if(shipment.status==='active'&&atOrigin&&free&&shipment.reserved>0) {
        const amount=Math.min(shipment.reserved,free);
        if(processFreight(economy,`${tick}-load-${shipment.id}-${train.id}`,{
          kind:'load',shipmentId:shipment.id,carrierId:train.id,stationId:origin.id,amount,
        }).ok) {free-=amount;train.marketLoad+=amount;}
      }
      if(shipment.carrierId!==train.id||!shipment.inTransit) continue;
      const deliver=atDestination&&shipment.status==='active';
      const returning=atOrigin&&shipment.status==='expired';
      if(!deliver&&!returning) continue;
      const stationId=deliver?dest.id:origin.id;
      const station=economy.stations[stationId];
      const amount=Math.min(shipment.inTransit,BUFFER_LIMIT-amountIn(station.stock,shipment.item));
      if(amount<=0) continue;
      if(processFreight(economy,`${tick}-${stationId}-${shipment.id}-${train.id}`,{
        kind:deliver?'deliver':'return',shipmentId:shipment.id,carrierId:train.id,stationId,amount,
      }).ok) {
        train.marketLoad-=amount;
        if(deliver&&station.teamId===null) addStock(station.stock,shipment.item,-amount);
      }
    }
  }
}

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
export function isEconomy(value:unknown):value is EconomyState {
  if(!object(value)) return false;
  const state=value as unknown as Partial<EconomyState>;
  if(!count(state.tick)||!count(state.nextId)||!count(state.currencyIssued)||!count(state.publicLiability)||
     !count(state.preparationTicks)||!count(state.shipmentTicks)) return false;
  if(!object(state.teams)||!object(state.stations)||!object(state.orders)||!object(state.shipments)||
     !object(state.relations)||!object(state.requests)||!object(state.freightReceipts)||!Array.isArray(state.notices)) return false;
  const {teams,stations}=state;
  return Object.entries(teams).every(([id,team])=>team?.id===id&&count(team.balance)&&count(team.online))&&
    Object.entries(stations).every(([id,station])=>station?.id===id&&
      (station.teamId===null||Object.hasOwn(teams,station.teamId))&&isStock(station.stock,Number.MAX_SAFE_INTEGER))&&
    Object.entries(state.shipments).every(([id,shipment])=>shipment?.id===id&&Object.hasOwn(stations,shipment.originId)&&
      Object.hasOwn(stations,shipment.destinationId)&&Object.hasOwn(teams,shipment.sellerTeamId)&&
      (shipment.buyerTeamId===null||Object.hasOwn(teams,shipment.buyerTeamId))&&
      ['active','complete','expired'].includes(shipment.status)&&[shipment.reserved,shipment.inTransit,shipment.delivered,shipment.unitPrice,shipment.expiresAt].every(count))&&
    Object.entries(state.orders).every(([id,order])=>order?.id===id&&Object.hasOwn(stations,order.stationId)&&
      (order.teamId===null||Object.hasOwn(teams,order.teamId))&&
      ['open','matched','expired','cancelled'].includes(order.status)&&['buy','sell'].includes(order.side)&&
      [order.remaining,order.amount,order.unitPrice,order.expiresAt].every(count));
}
