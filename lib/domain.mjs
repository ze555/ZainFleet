export const states = ['created','received','in_transit','at_hub','assigned','out_for_delivery','failed','delivered','returned','cancelled'];
export const transitions = {
 created:['received','cancelled'],received:['in_transit','assigned','cancelled'],in_transit:['at_hub','failed'],at_hub:['in_transit','assigned','returned'],assigned:['out_for_delivery','at_hub'],out_for_delivery:['failed','delivered'],failed:['assigned','at_hub','returned'],delivered:[],returned:[],cancelled:[]
};
export const roles = ['admin','ops','warehouse','driver','finance','support','merchant'];
export const roleActions = {
 admin:states, ops:['received','in_transit','at_hub','assigned','out_for_delivery','failed','returned','cancelled'],
 warehouse:['received','in_transit','at_hub','returned'],driver:['out_for_delivery','failed','delivered'],finance:[],support:[],merchant:['cancelled']
};
export function canMove(role,from,to){return !(role==='merchant'&&from!=='created')&&!!transitions[from]?.includes(to)&&!!roleActions[role]?.includes(to)}
export function validLocation(lat,lng){return typeof lat==='number'&&typeof lng==='number'&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180}
export function money(v){if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1000000)throw Error('قيمة مالية غير صالحة');return Math.round(v*1000)}
export function csvCell(v){let s=String(v??'');if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
