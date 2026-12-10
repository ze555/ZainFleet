import { NotificationDemo } from './components/NotificationDemo.tsx';
import { fleetVehicleArt } from './utils/fleetVehicleArt.ts';
import { OilOperations } from './components/OilOperations.tsx';
import L from 'leaflet';
import { SmartFleet } from './components/SmartFleet.tsx';
import { AccessControl } from './components/AccessControl.tsx';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Navbar } from './components/Navbar.tsx';
import { UsersManagement } from './components/UsersManagement.tsx';
import { VehicleProfiles } from './components/VehicleProfiles.tsx';
import { CanDashboard } from './components/CanDashboard.tsx';
import { TripMap } from './components/TripMap.tsx';
import { TodayGpsRoute } from './components/TodayGpsRoute.tsx';
import { TripsList } from './components/TripsList.tsx';
import { VehicleDataView } from './components/VehicleDataView.tsx';
import { AlertsView } from './components/AlertsView.tsx';
import { CanSensorsLog } from './components/CanSensorsLog.tsx';
import { DiagnosticView } from './components/DiagnosticView.tsx';
import { PrivacyPolicy } from './components/PrivacyPolicy.tsx';
import { BottomNav } from './components/BottomNav.tsx';
import { InstrumentCluster } from './components/InstrumentCluster.tsx';
import { MobileDrawer } from './components/MobileDrawer.tsx';
import { DeviceInfo, TelemetrySnapshot } from './types/fleet.ts';
import { decodeCanMetrics, generateVehicleAlerts } from './utils/canBusDecoder.ts';
import {
  Car,
  Users,
  Bell,
  RotateCw,
  Server,
  ChevronDown,
  Trash2,
  Radio,
  Settings,
  LockKeyhole, Eye, EyeOff, LogIn, ShieldCheck, Wifi, LogOut, Search, MapPin, Gauge, Fuel, Thermometer, AlertTriangle, Activity, Maximize2, Layers, Pause, Navigation, Route,
} from 'lucide-react';

type SafetyZone = {kind?:'circle';lat:number;lng:number;radius:number}|{kind:'rectangle';south:number;north:number;west:number;east:number};
function zoneHasPoint(zone:SafetyZone,lat:number,lng:number){
 return zone.kind==='rectangle'?lat>=zone.south&&lat<=zone.north&&lng>=zone.west&&lng<=zone.east:L.latLng(zone.lat,zone.lng).distanceTo([lat,lng])<=zone.radius;
}
type ZoneScope={mode:'all'}|{mode:'driver';username:string}|{mode:'group';imeis:string[]};
function CompanyFleetOverview({devices,onSelect,geoOnly=false,onGeofence,commandOnly=false,onBack}:{devices:DeviceInfo[];onSelect:(id:string)=>void;geoOnly?:boolean;onGeofence?:()=>void;commandOnly?:boolean;onBack?:()=>void}){
 const [wall,setWall]=useState(false);
 const lightOverview=!geoOnly&&!commandOnly&&!!onGeofence;
 const [mapFocus,setMapFocus]=useState('');
 const [mapSearch,setMapSearch]=useState('');
 const [mapStyle,setMapStyle]=useState('الشوارع');
 const [detailOpen,setDetailOpen]=useState(true);
 const baseLayers=React.useRef<Record<string,L.TileLayer>>({});
 const chooseMapStyle=(name:string)=>{const m=map.current,tiles=baseLayers.current;if(!m||!tiles[name])return;Object.values(tiles).forEach(t=>{if(m.hasLayer(t))m.removeLayer(t)});tiles[name].addTo(m);setMapStyle(name)};
 const focusVehicle=(id:string)=>{setMapFocus(id);setDetailOpen(true);const marker=markers.current.get(id)?.marker;if(marker&&map.current)map.current.setView(marker.getLatLng(),Math.max(map.current.getZoom(),15));};
 const [lastRefresh,setLastRefresh]=useState<number|null>(null);
 const [scope,setScope]=useState<ZoneScope>({mode:'all'});
 useEffect(()=>{if(!wall)return;const old=document.body.style.overflow;document.body.style.overflow='hidden';const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setWall(false)};window.addEventListener('keydown',key);return()=>{document.body.style.overflow=old;window.removeEventListener('keydown',key)}},[wall]);
 const [driverReady,setDriverReady]=useState(false);
 const el=React.useRef<HTMLDivElement>(null),map=React.useRef<L.Map|null>(null),layer=React.useRef<L.LayerGroup|null>(null),fitted=React.useRef(false);
 const markers=React.useRef(new Map<string,{marker:L.Marker;target:L.LatLng;frame:number}>());
 const [simulate,setSimulate]=useState(false);
 const [demoRoutes,setDemoRoutes]=useState<Record<string,L.LatLngTuple[]>>({});
 useEffect(()=>{if(!simulate){setDemoRoutes({});return;}const controller=new AbortController();const demoIds=devices.filter(d=>d.demo===true).map(d=>d.imei);const load=async()=>{const out:Record<string,L.LatLngTuple[]>={};await Promise.all(demoIds.map(async id=>{try{const r=await fetch('/api/devices/'+encodeURIComponent(id)+'/history?limit=500',{signal:controller.signal,cache:'no-store'});if(!r.ok)return;const data=await r.json();const points=data.filter((x:any)=>x.record?.demo===true&&x.record?.scenario==='oil-showcase-v3'&&Number.isFinite(x.record.latitude)&&Number.isFinite(x.record.longitude)).sort((a:any,b:any)=>a.record.timestampMs-b.record.timestampMs).map((x:any)=>[x.record.latitude,x.record.longitude] as L.LatLngTuple);if(points.length>1)out[id]=points}catch{}}));if(!controller.signal.aborted)setDemoRoutes(out)};void load();return()=>controller.abort()},[simulate,devices.filter(d=>d.demo===true).map(d=>d.imei).join(',')]);
 useEffect(()=>{if(!simulate)return;let frame=0;const start=performance.now();const tick=(now:number)=>{for(const [id,route] of Object.entries(demoRoutes)){const m=markers.current.get(id)?.marker;if(!m||route.length<2)continue;const p=((now-start)/900)% (route.length-1),i=Math.floor(p),f=p-i;const a=route[i],b=route[i+1];m.setLatLng([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);}frame=requestAnimationFrame(tick)};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)},[simulate,demoRoutes]);
 const [rows,setRows]=useState<{imei:string;t:TelemetrySnapshot|null;events:{code:string;description:string;severity:string;observed_at?:string}[];failed:boolean;plans?:{due_at?:string;status?:string}[];orders?:{status?:string}[];maintenanceOk?:boolean}[]>([]);
 const [drivers,setDrivers]=useState<{username:string;enabled:boolean;devices:string[];driverName?:string;displayName:string;vehicleType?:string}[]>([]);
 useEffect(()=>{let active=true;const load=async()=>{try{const r=await fetch('/api/admin/users',{cache:'no-store'});if(!r.ok)return;const a=await r.json();if(active){setDrivers(Array.isArray(a.users)?a.users:[]);setDriverReady(true)}}catch{}};void load();const timer=setInterval(load,10000);return()=>{active=false;clearInterval(timer)}},[]);
 const vehicleLabel=(imei:string,fallback?:string)=>{const u=drivers.find(x=>x.devices?.includes(imei));return {car:u?.vehicleType||fallback||imei,driver:u?.driverName||u?.displayName||'سائق غير مسجل'}};
 const [expanded,setExpanded]=useState(false);
 const [speedLimit,setSpeedLimit]=useState(80);
 const [zone,setZone]=useState<SafetyZone|null>(null);
 const [zoneRadius,setZoneRadius]=useState(1000);
 const [zonePick,setZonePick]=useState<'rectangle'|'circle'|null>(null);
 const [zoneFirst,setZoneFirst]=useState<L.LatLng|null>(null);
 const [zoneNotice,setZoneNotice]=useState('');
 const zoneLayer=React.useRef<L.Circle|L.Rectangle|null>(null);
 const startZone=(kind:'rectangle'|'circle')=>{setZoneFirst(null);setZoneNotice('');setZonePick(kind);setExpanded(true)};
 const cancelZone=()=>{setZonePick(null);setZoneFirst(null);setZoneNotice('')};
 const zoomZone=()=>{if(zoneLayer.current){map.current?.fitBounds(zoneLayer.current.getBounds(),{padding:[35,35],maxZoom:17});setExpanded(true)}};
 const resizeZone=(value:number)=>{const radius=Math.max(100,Math.min(100000,value||100));setZoneRadius(radius);setZone(z=>z&&z.kind!=='rectangle'?{...z,radius}:z)};

 const [journey,setJourney]=useState<{imei:string;destination:string;eta:string}|null>(null);
 const [journeyImei,setJourneyImei]=useState('');
 const [destination,setDestination]=useState('');
 const [eta,setEta]=useState('');
 const [clock,setClock]=useState(Date.now());
 const [safetyStatus,setSafetyStatus]=useState('');
 const [safetyReady,setSafetyReady]=useState(false);
 const [safetyBusy,setSafetyBusy]=useState(false);
 const [audit,setAudit]=useState<{actor:string;created_at:string;settings:{speedLimit:number}}[]>([]);
 useEffect(()=>{let active=true;fetch('/api/oil-safety',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return r.json()}).then(v=>{if(!active)return;if(v){setSpeedLimit(v.speedLimit);setZone(v.zone);setJourney(v.journey);if(v.zoneScope)setScope(v.zoneScope);if(v.zone&&v.zone.kind!=='rectangle')setZoneRadius(v.zone.radius)}setSafetyReady(true)}).catch(()=>{if(active)setSafetyStatus('تعذر تحميل إعدادات الشركة؛ الحفظ غير متاح')});return()=>{active=false}},[]);
 const saveSafety=async()=>{setSafetyBusy(true);try{const r=await fetch('/api/oil-safety',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(geoOnly?{section:'geofence',zone,zoneScope:scope}:{section:'operations',speedLimit,journey})});if(!r.ok)throw Error();setSafetyStatus('تم حفظ إعدادات الشركة في قاعدة البيانات')}catch{setSafetyStatus('تعذر الحفظ؛ لم يتم تأكيد تسجيل التعديلات')}finally{setSafetyBusy(false)}};
 const loadAudit=async()=>{try{const r=await fetch('/api/oil-safety/audit',{cache:'no-store'});if(!r.ok)throw Error();setAudit(await r.json());setSafetyStatus('تم تحميل سجل التعديلات')}catch{setSafetyStatus('تعذر تحميل سجل التعديلات')}};

 useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),10000);return()=>clearInterval(t)},[]);
 useEffect(()=>{
 const m=map.current;if(!m||!zonePick)return;
 const container=m.getContainer();container.style.cursor='crosshair';m.doubleClickZoom.disable();
 const options={color:'#fbbf24',weight:2,dashArray:'6 6',fillOpacity:.15,interactive:false};
 let preview:L.Circle|L.Rectangle|null=null;
 const first=zoneFirst?L.circleMarker(zoneFirst,{radius:7,color:'#fbbf24',fillOpacity:1,interactive:false}).addTo(m):null;
 const move=(e:L.LeafletMouseEvent)=>{if(!zoneFirst)return;const p=e.latlng.wrap();preview?.remove();preview=zonePick==='rectangle'?L.rectangle(L.latLngBounds(zoneFirst,p),options).addTo(m):L.circle(zoneFirst,{...options,radius:Math.max(100,Math.min(100000,zoneFirst.distanceTo(p)))}).addTo(m)};
 const click=(e:L.LeafletMouseEvent)=>{
 const p=e.latlng.wrap();if(Math.abs(p.lat)>85){setZoneNotice('اختر موقعاً بين خطي العرض 85 شمالاً وجنوباً');return}
 if(!zoneFirst){setZoneFirst(p);setZoneNotice('');return}
 if(zonePick==='rectangle'){
 const south=Math.min(zoneFirst.lat,p.lat),north=Math.max(zoneFirst.lat,p.lat),west=Math.min(zoneFirst.lng,p.lng),east=Math.max(zoneFirst.lng,p.lng);
 if(north-south<.00001||east-west<.00001||east-west>180){setZoneNotice('اختر زاوية مقابلة مختلفة ضمن المنطقة نفسها');return}
 setZone({kind:'rectangle',south,north,west,east});
 }else{const radius=Math.round(zoneFirst.distanceTo(p));if(radius<100||radius>100000){setZoneNotice('المسافة المطلوبة بين 100 متر و100 كم');return}setZone({kind:'circle',lat:zoneFirst.lat,lng:zoneFirst.lng,radius});setZoneRadius(radius)}
 setZoneFirst(null);setZonePick(null);setZoneNotice('تم تحديد النطاق — احفظه لاعتماده');
 };
 m.on('mousemove',move);m.on('click',click);
 return()=>{m.off('mousemove',move);m.off('click',click);preview?.remove();first?.remove();container.style.cursor='';m.doubleClickZoom.enable()};
 },[zonePick,zoneFirst]);
 useEffect(()=>{const m=map.current;if(!m)return;zoneLayer.current?.remove();const options={color:'#22d3ee',weight:3,fillOpacity:.16,interactive:false};zoneLayer.current=geoOnly&&zone?(zone.kind==='rectangle'?L.rectangle([[zone.south,zone.west],[zone.north,zone.east]],options):L.circle([zone.lat,zone.lng],{...options,radius:zone.radius})).addTo(m):null;return()=>{zoneLayer.current?.remove();zoneLayer.current=null}},[zone,geoOnly]);
 const [group,setGroup]=useState('الكل');
 const groupNames=['الإدارة','النقل','الخدمات الميدانية','التوزيع','غير مصنفة'];
 const groupOf=(imei:string)=>({'000000000000901':'الإدارة','000000000000902':'النقل','000000000000903':'الخدمات الميدانية','000000000000904':'التوزيع'} as Record<string,string>)[imei]||'غير مصنفة';
 const eligibleDrivers=drivers.filter(u=>u.enabled&&u.devices?.some(id=>devices.some(d=>d.imei===id)));
 const selectedDriver=scope.mode==='driver'?eligibleDrivers.find(u=>u.username===scope.username):undefined;
 const groupIds=scope.mode==='group'?scope.imeis:[];
 const visible=devices.filter(d=>commandOnly?true:geoOnly?(scope.mode==='all'||(scope.mode==='driver'&&!!selectedDriver?.devices.includes(d.imei))||(scope.mode==='group'&&groupIds.includes(d.imei))):(group==='الكل'||groupOf(d.imei)===group));
 const scopeValid=!geoOnly||scope.mode==='all'||(scope.mode==='driver'&&driverReady&&!!selectedDriver)||(scope.mode==='group'&&groupIds.length>0&&groupIds.every(id=>devices.some(d=>d.imei===id)));
 const scopeLabel=scope.mode==='all'?'كامل الأسطول':scope.mode==='driver'?'السائق: '+(selectedDriver?.driverName||selectedDriver?.displayName||'غير محدد'):'مجموعة مخصصة ('+visible.length+' مركبة)';
 const scopeKey=JSON.stringify(scope);
 const ids=devices.map(d=>d.imei).join(',');
 useEffect(()=>{let active=true,busy=false;const load=async()=>{if(busy)return;busy=true;try{const data=await Promise.all(ids.split(',').filter(Boolean).map(async imei=>{try{const [t,e]=await Promise.all([fetch('/api/devices/'+imei+'/latest'),fetch('/api/smart-fleet/'+imei)]);const smart=e.ok?await e.json():null;return {imei,t:t.ok?await t.json():null,events:Array.isArray(smart?.events)?smart.events:[],plans:Array.isArray(smart?.plans)?smart.plans:[],orders:Array.isArray(smart?.orders)?smart.orders:[],maintenanceOk:!!smart,failed:!t.ok||!e.ok};}catch{return {imei,t:null,events:[],failed:true};}}));if(active){setRows(data);setLastRefresh(Date.now())}}finally{busy=false;}};void load();const timer=setInterval(load,10000);return()=>{active=false;clearInterval(timer)};},[ids]);
 useEffect(()=>{if(!el.current)return;const m=L.map(el.current).setView([32.8872,13.2084],11);map.current=m;const updateZoomLabel=()=>m.getContainer().classList.toggle('zf-map-close-zoom',m.getZoom()>=15);updateZoomLabel();m.on('zoomend',updateZoomLabel);const tiles={'التضاريس':L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxNativeZoom:17,maxZoom:19,attribution:'© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)'}),'الشوارع':L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(m),'الأقمار الصناعية (Satellite)':L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics and the GIS User Community'})};baseLayers.current=tiles;L.control.layers(tiles,{},{position:'topright'}).addTo(m);m.on('baselayerchange',(e:L.LayersControlEvent)=>setMapStyle(e.name));L.control.scale({imperial:false,position:'bottomright'}).addTo(m);layer.current=L.layerGroup().addTo(m);const ro=new ResizeObserver(()=>m.invalidateSize());ro.observe(el.current);return()=>{ro.disconnect();for(const x of markers.current.values())cancelAnimationFrame(x.frame);markers.current.clear();m.remove();map.current=null;layer.current=null;fitted.current=false};},[]);
 useEffect(()=>{map.current?.getContainer().classList.toggle('zf-premium-street-map',lightOverview&&mapStyle==='الشوارع')},[mapStyle,lightOverview]);
 const items=visible.map(d=>{const r=rows.find(x=>x.imei===d.imei);const rec=r?.t?.record;let m=null;try{m=rec?decodeCanMetrics(rec):null}catch{}return {imei:d.imei,d,t:r?.t??null,events:Array.isArray(r?.events)?r.events:[],failed:r?.failed??true,m};});
 useEffect(()=>{fitted.current=false},[group,scopeKey]);
 const faults=items.flatMap(r=>[...r.events,...(r.m?.diagnostic.dtcCodes||[]).map(c=>({code:c.code,description:c.descriptionAr,severity:'warning'}))].map(f=>({...f,d:r.d})));
 useEffect(()=>{const g=layer.current,m=map.current;if(!g||!m)return;const keep=new Set<string>();const bounds:L.LatLngTuple[]=[];for(const r of items){const p=r.t?.record;if(!p||!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180||(!p.latitude&&!p.longitude))continue;const point:L.LatLngTuple=[p.latitude,p.longitude];bounds.push(point);const liveAlerts=r.m?generateVehicleAlerts(r.m):[];const severe=r.events.some(e=>e.severity==='critical')||liveAlerts.some(e=>e.type==='danger');const hasFault=severe||r.events.length>0||(r.m?.diagnostic.dtcCodes?.length??0)>0||liveAlerts.some(e=>e.type==='warning');const color=severe?'#ef4444':hasFault?'#f59e0b':r.d.connected?'#16a34a':'#64748b';keep.add(r.imei);const selectedTag=lightOverview&&r.imei===(mapFocus&&items.some(x=>x.imei===mapFocus)?mapFocus:items[0]?.imei);const icon=L.divIcon({className:'zf-moving-car'+(selectedTag?' zf-map-marker-selected':'')+(hasFault?(severe?' zf-fault-critical':' zf-fault-warning'):''),html:'<div class="zf-map-car-dot" style="background:'+color+'"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 10 2-5h10l2 5M4 10h16v8H4zM7 18v2m10-2v2M7 14h1m8 0h1"/></svg></div>',iconSize:[26,26],iconAnchor:[13,13]});let entry=markers.current.get(r.imei);if(!entry){entry={marker:L.marker(point,{icon}).addTo(g),target:L.latLng(point),frame:0};markers.current.set(r.imei,entry)}const marker=entry.marker;marker.setIcon(icon);marker.setZIndexOffset(selectedTag?500:0);if(!simulate||!demoRoutes[r.imei]){const dest=L.latLng(point);if(!entry.target.equals(dest)||(!entry.frame&&!marker.getLatLng().equals(dest))){cancelAnimationFrame(entry.frame);const from=marker.getLatLng(),start=performance.now(),duration=1500;entry.target=dest;const e=entry;const tick=(now:number)=>{const f=Math.min(1,(now-start)/duration);marker.setLatLng([from.lat+(dest.lat-from.lat)*f,from.lng+(dest.lng-from.lng)*f]);e.frame=f<1?requestAnimationFrame(tick):0};entry.frame=requestAnimationFrame(tick)}}else{cancelAnimationFrame(entry.frame);entry.frame=0;}marker.off('click');marker.unbindTooltip();const label=document.createElement('div');const names=vehicleLabel(r.imei,r.d.name);label.dir='rtl';label.className='zf-map-tag';const car=document.createElement('span');car.className='zf-map-car-name';car.textContent=names.car;const driver=document.createElement('span');driver.className='zf-map-driver-name';driver.textContent=names.driver==='سائق غير مسجل'?'':names.driver;label.append(car);if(driver.textContent)label.append(driver);const km=r.m?.speed.displaySpeedKmH??null;const readout=simulate&&demoRoutes[r.imei]?'محاكاة مرئية — ليست حركة حية':'السرعة: '+(km===null?'—':Math.round(km)+' كم/س')+(r.d.connected&&!r.t?.isStale?'':' (آخر قراءة)');label.title=[names.car,names.driver,readout,hasFault?(severe?'سجل حرج / تحذير':'سجل عطل أو تحذير'):'',!geoOnly?'اضغط لعرض التفاصيل':''].filter(Boolean).join('\n');label.style.cursor=zonePick?'crosshair':geoOnly?'default':'pointer';label.addEventListener('click',()=>{if(!zonePick&&!geoOnly){if(lightOverview)focusVehicle(r.imei);else onSelect(r.imei)}});marker.bindTooltip(label,{className:'zf-compact-vehicle-label'+(selectedTag?' zf-map-tag-selected':'')+(severe?' zf-tag-critical':hasFault?' zf-tag-warning':!r.d.connected?' zf-tag-offline':''),permanent:true,direction:'top',offset:[0,-15],opacity:1,interactive:!zonePick});marker.on('click',()=>{if(zonePick)m.fire('click',{latlng:marker.getLatLng()});else if(lightOverview)focusVehicle(r.imei);else onSelect(r.imei)});}for(const [id,e] of markers.current){if(!keep.has(id)){cancelAnimationFrame(e.frame);g.removeLayer(e.marker);markers.current.delete(id)}}if(bounds.length&&!fitted.current){m.fitBounds(L.latLngBounds(bounds),{padding:[30,30],maxZoom:14});fitted.current=true}},[rows,devices,onSelect,drivers,group,scopeKey,simulate,demoRoutes,zonePick,geoOnly,mapFocus,lightOverview]);
 const connected=items.filter(r=>r.d.connected&&!r.t?.isStale&&r.t?.record);const moving=connected.filter(r=>(r.m?.speed.displaySpeedKmH??0)>3);const stopped=connected.filter(r=>r.m?.speed.displaySpeedKmH!=null&&r.m.speed.displaySpeedKmH<=3);const distance=visible.filter(d=>typeof d.totalDistanceKm==='number'&&Number.isFinite(d.totalDistanceKm));const fuel=items.map(r=>r.m?.fuel.levelPercent).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));const critical=items.filter(r=>r.events.some(e=>e.severity==='critical')||(r.m&&generateVehicleAlerts(r.m).some(e=>e.type==='danger')));const coverage=visible.length?Math.round(connected.length/visible.length*100):null;
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setExpanded(false);setZonePick(null);setZoneFirst(null)}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
 const fresh=items.filter(r=>r.d.connected&&r.t&&!r.t.isStale&&r.t.record);
 const demoRows=items.filter(r=>r.d.demo===true&&r.t?.record);
 const demoOnlyFleet=items.length>0&&items.every(r=>r.d.demo===true);
 const demoMoving=demoRows.filter(r=>(r.m?.speed.displaySpeedKmH??0)>3);
 const demoSpeeding=demoRows.filter(r=>(r.m?.speed.displaySpeedKmH??0)>speedLimit);
 const speeding=fresh.filter(r=>(r.m?.speed.displaySpeedKmH??0)>speedLimit);
 const validPosition=(r:typeof items[number])=>{const p=r.t?.record;return !!p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180&&(p.latitude!==0||p.longitude!==0)};
 const located=items.filter(validPosition);
 const liveLocated=fresh.filter(validPosition);
 const outside=zone?liveLocated.filter(r=>!zoneHasPoint(zone,r.t!.record.latitude,r.t!.record.longitude)):[];
 const inside=zone?liveLocated.filter(r=>zoneHasPoint(zone,r.t!.record.latitude,r.t!.record.longitude)):[];
 const historical=located.filter(r=>!liveLocated.includes(r));
 const scopedLocated=(demoOnlyFleet?located.filter(r=>r.d.demo===true):liveLocated).filter(r=>scope.mode==='all'||(scope.mode==='driver'&&!!selectedDriver?.devices.includes(r.imei))||(scope.mode==='group'&&groupIds.includes(r.imei)));
 const outsideKpi=safetyReady&&zone&&(scope.mode!=='driver'||driverReady&&!!selectedDriver)&&scopedLocated.length>0?scopedLocated.filter(r=>!zoneHasPoint(zone,r.t!.record.latitude,r.t!.record.longitude)).length:null;

 const journeyDevice=devices.find(d=>d.imei===journey?.imei);
 const positionStatus=(r:typeof items[number])=>!zone?'لا يوجد نطاق':!validPosition(r)?'لا يوجد موقع':(zoneHasPoint(zone,r.t!.record.latitude,r.t!.record.longitude)?'داخل':'خارج')+(r.d.demo?' — تجريبي':liveLocated.includes(r)?' — حي':' — آخر موقع محفوظ');
 const report=()=>{
 if(!zone||!scopeValid||!items.length)return;
 const w=window.open('','_blank');if(!w){setSafetyStatus('اسمح بالنوافذ المنبثقة لعرض التقرير');return;}
 const esc=(v:unknown)=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c));
 const details=zone.kind==='rectangle'?'من '+zone.south.toFixed(5)+', '+zone.west.toFixed(5)+' إلى '+zone.north.toFixed(5)+', '+zone.east.toFixed(5):'المركز '+zone.lat.toFixed(5)+', '+zone.lng.toFixed(5)+' | نصف القطر '+zone.radius+' متر';
 const trs=items.map((r,i)=>{const names=vehicleLabel(r.imei,r.d.name),p=r.t?.record;return '<tr>'+[i+1,names.car,names.driver,r.imei,positionStatus(r),validPosition(r)?p!.latitude.toFixed(5)+', '+p!.longitude.toFixed(5):'—',p&&Number.isFinite(Date.parse(p.timestamp))?new Date(p.timestamp).toLocaleString('ar-LY'):'—'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>'}).join('');
 w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ZainFleet — تقرير النطاق الجغرافي</title><style>@page{size:A4 landscape;margin:12mm}body{font:13px Arial;color:#142238}h1{color:#075985}table{border-collapse:collapse;width:100%;margin-top:16px}th,td{border:1px solid #bcc8d5;padding:8px;text-align:right}th{background:#e0f2fe}thead{display:table-header-group}tr{break-inside:avoid}@media print{button{display:none}}</style></head><body><h1>ZainFleet AI | تقرير النطاق الجغرافي</h1><p>تاريخ الإصدار: '+esc(new Date().toLocaleString('ar-LY'))+'</p><p>التغطية: '+esc(scopeLabel)+' | '+esc(details)+'</p><p>إجمالي المركبات: '+items.length+' | داخل حي: '+inside.length+' | خارج حي: '+outside.length+' | دون موقع حي: '+(items.length-liveLocated.length)+'</p><p>لقطة للقراءات المتاحة وللنطاق المعروض حالياً، وقد يكون غير محفوظ. ليست سجلاً تاريخياً للدخول والخروج. المواقع القديمة أو التجريبية ليست إنذارات حية.</p><button onclick="window.print()">طباعة / حفظ PDF</button><table><thead><tr>'+['ت','المركبة','السائق','IMEI','الحالة','الإحداثيات','وقت GPS'].map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+trs+'</tbody></table></body></html>');
 w.document.close();w.focus();
 };
 const dueVehicles=visible.filter(d=>rows.find(r=>r.imei===d.imei)?.plans?.some(p=>p.due_at&&p.status!=='completed'&&p.status!=='cancelled'&&Date.parse(p.due_at)<=clock+7*86400000));
 const activeRepairs=visible.filter(d=>rows.find(r=>r.imei===d.imei)?.orders?.some(o=>o.status==='open'||o.status==='in_progress'));
 const maintenanceKnown=visible.filter(d=>rows.find(r=>r.imei===d.imei)?.maintenanceOk).length;
 const commandCards=[
 ['إجمالي الأسطول',visible.length,'#67e8f9'],
 ['قراءات متصلة',connected.length,'#4ade80'],
 ['مركبات تتحرك',moving.length,'#38bdf8'],
 ['مركبات متوقفة',stopped.length,'#fbbf24'],
 ['دون قراءة متصلة',visible.length-connected.length,'#94a3b8'],
 ['مركبات بسجل حرج',critical.length,'#f87171'],
 ['تجاوز حد السرعة',safetyReady?speeding.length:'—','#fbbf24'],
 ['صيانة خلال 7 أيام أو متأخرة',maintenanceKnown?dueVehicles.length:'—','#fbbf24'],
 ['مركبات بأوامر إصلاح مفتوحة',maintenanceKnown?activeRepairs.length:'—','#f87171'],
 ['تغطية التتبع',coverage===null?'—':coverage+'%','#67e8f9'],
 ['المسافة التراكمية المسجلة',distance.length?Math.round(distance.reduce((n,d)=>n+(d.totalDistanceKm??0),0)).toLocaleString()+' كم':'—','#a5b4fc'],
 ['متوسط آخر مستوى الوقود',fuel.length?Math.round(fuel.reduce((n,v)=>n+v,0)/fuel.length)+'%':'—','#67e8f9']
 ] as const;
 const commandPanel=<div className="space-y-3">
 <div className="flex flex-wrap gap-2 items-center"><button className="rounded-xl bg-cyan-700 px-4 py-3" onClick={()=>setWall(v=>!v)}>{wall?'إنهاء وضع غرفة العمليات':'⛶ وضع غرفة العمليات — ملء الشاشة'}</button>{onBack&&<button className="rounded-xl bg-slate-700 px-4 py-3" onClick={onBack}>العودة للرئيسية</button>}{onGeofence&&<button className="rounded-xl bg-slate-700 px-4 py-3" onClick={onGeofence}>النطاقات الجغرافية</button>}<span className="text-cyan-200 text-sm">{new Date(clock).toLocaleString('ar-LY')}</span></div>
 <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">{commandCards.map(([label,value,color])=><div key={label} className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-950 p-4"><small className="text-slate-300">{label}</small><p className="text-3xl font-bold mt-2" style={{color}}>{value}</p></div>)}</div>
 <div className="rounded-xl border border-slate-700 p-3 text-sm text-slate-300">آخر دورة استعلام: {lastRefresh?new Date(lastRefresh).toLocaleTimeString('ar-LY'):'جاري التحميل'} · بيانات الصيانة من {maintenanceKnown} / {visible.length} مركبة (حتى 200 سجل لكل قسم) · السجلات الحرجة قد تكون تاريخية. تغطية التتبع لا تعني الجاهزية الفنية. لا تُحتسب المحاكاة كاتصال حي.</div>
 <div className="grid md:grid-cols-2 gap-3"><div className="rounded-xl bg-slate-900 border border-slate-700 p-3 space-y-2"><h3 className="font-bold text-cyan-300">التغطية حسب التصنيف الحالي</h3>{groupNames.map(name=>{const ds=items.filter(r=>groupOf(r.imei)===name);const count=ds.filter(r=>connected.includes(r)).length;const pct=ds.length?Math.round(count/ds.length*100):0;return <div key={name}><div className="flex justify-between text-sm"><span>{name}</span><span>{count} / {ds.length}</span></div><div className="bg-slate-700 h-2 rounded-full overflow-hidden"><div className="bg-cyan-500 h-full" style={{width:pct+'%'}}/></div></div>})}<p className="text-xs text-slate-400">التصنيفات الحالية أولية للعرض، وليست مواقع تشغيل معتمدة.</p></div><div className="rounded-xl bg-slate-900 border border-slate-700 p-3 space-y-2"><h3 className="font-bold text-cyan-300">أولويات المراجعة التشغيلية</h3><p>سجل حرج: {critical.length} مركبة</p><p>صيانة قريبة أو متأخرة: {maintenanceKnown?dueVehicles.length:'غير متاح'}</p><p>الرحلة المسجلة: {journey?(Date.parse(journey.eta)<clock?'تجاوزت الموعد المتوقع — تحقق من الوصول':'موعد الوصول لم يحن'):'لا توجد رحلة مسجلة'}</p><p className="text-xs text-amber-200">لا يعتمد قرار السلامة على هذه الشاشة وحدها؛ تحقق من البيانات والإجراءات المعتمدة.</p></div></div>
 </div>;
 const focused=items.find(r=>r.imei===mapFocus)||items[0];
 const matching=items.filter(r=>{const n=vehicleLabel(r.imei,r.d.name);return [n.car,n.driver,r.imei].some(v=>v.toLowerCase().includes(mapSearch.trim().toLowerCase()))});
 const visualStatus=(r:typeof items[number])=>{const live=r.m?generateVehicleAlerts(r.m):[];return r.events.some(e=>e.severity==='critical')||live.some(e=>e.type==='danger')?'critical':r.events.length||r.m?.diagnostic.dtcCodes.length||live.some(e=>e.type==='warning')?'warning':r.d.connected&&!r.t?.isStale&&r.t?.record?'online':'offline'};
 const visualStatusText:Record<string,string>={critical:'سجل حرج / تنبيه',warning:'سجل عطل / تحذير',online:'قراءة متصلة',offline:'دون قراءة متصلة'};
 const thumb=<svg viewBox="0 0 120 60" aria-hidden="true" fill="none"><ellipse cx="60" cy="51" rx="50" ry="5" fill="#9eb2c7" opacity=".35"/><path d="M9 38 13 26 34 23 46 10 83 10 95 24 109 28 113 44 105 48H15Z" fill="#e9f0f8" stroke="#819ab4" strokeWidth="1.5"/><path d="M47 13H65V25H37ZM69 13H82L92 25H69Z" fill="#5d7d9c"/><path d="M14 31H29L30 36H12M100 31H111V36H100" fill="#e0a530"/><path d="M15 41H105" stroke="#7991a9" strokeWidth="2"/><circle cx="30" cy="46" r="10" fill="#263747"/><circle cx="93" cy="46" r="10" fill="#263747"/><circle cx="30" cy="46" r="5" fill="#b6c7d7"/><circle cx="93" cy="46" r="5" fill="#b6c7d7"/><path d="M67 27V41M75 30h8" stroke="#8ba2b8" strokeWidth="1.5"/></svg>;
 const renderVehicleArt=(name:string)=>{const src=fleetVehicleArt(name);return src?<img src={src} alt="" title="صورة توضيحية للطراز وليست صورة المركبة الفعلية" className="zf-reference-vehicle-art" draggable={false}/>:thumb};
 const fleetList=<aside className="zf-light-list"><h3><span className="zf-premium-list-title"><Car size={20}/> قائمة المركبات</span><span className="zf-premium-count">{items.length}</span></h3><label className="zf-light-search"><Search size={17}/><input aria-label="البحث عن مركبة أو سائق" placeholder="البحث عن مركبة أو سائق..." value={mapSearch} onChange={e=>setMapSearch(e.target.value)}/></label><label className="zf-premium-group-select"><Layers size={16}/><select aria-label="تصفية حسب مجموعة المركبات" value={group} onChange={e=>setGroup(e.target.value)}>{['الكل',...groupNames].map(g=><option key={g} value={g}>{g==='الكل'?'جميع المجموعات':g} ({devices.filter(d=>g==='الكل'||groupOf(d.imei)===g).length})</option>)}</select></label><div className="zf-light-list-scroll">{matching.map(r=>{const n=vehicleLabel(r.imei,r.d.name);return <button key={r.imei} type="button" className={'zf-light-vehicle '+(focused?.imei===r.imei?'selected':'')} onClick={()=>focusVehicle(r.imei)}><i className={'zf-light-dot '+visualStatus(r)}/><span className="zf-light-thumb">{renderVehicleArt(n.car)}</span><span className="zf-light-vehicle-name"><strong>{n.car}</strong><small>{n.driver}</small></span><small className="zf-light-speed" title="آخر سرعة مسجلة">{r.m?.speed.displaySpeedKmH==null?'—':Math.round(r.m.speed.displaySpeedKmH)+' كم/س'}</small></button>})}{!matching.length&&<p className="zf-light-empty">لا توجد مركبات مطابقة</p>}</div><small className="zf-light-empty">المعروض: {matching.length} من {items.length}</small></aside>;
 const fleetDetail=<aside className="zf-light-detail">{focused&&detailOpen?<><div className="zf-light-detail-top"><button className="zf-premium-close" title="إخفاء تفاصيل المركبة" aria-label="إخفاء تفاصيل المركبة" onClick={()=>setDetailOpen(false)}>×</button><span className={'zf-light-status '+visualStatus(focused)}>● {visualStatusText[visualStatus(focused)]}{focused.d.demo?' · تجريبي':''}</span></div><div className="zf-light-bigcar">{renderVehicleArt(vehicleLabel(focused.imei,focused.d.name).car)}</div><h3>{vehicleLabel(focused.imei,focused.d.name).car}</h3><p>{vehicleLabel(focused.imei,focused.d.name).driver}</p><div className="zf-light-detail-metrics">{[['الوقود',focused.m?.fuel.levelPercent,'%',<Fuel size={22}/>],['السرعة',focused.m?.speed.displaySpeedKmH,'كم/س',<Gauge size={22}/>],['الحرارة',focused.m?.engine.coolantTempC,'°C',<Thermometer size={22}/>]].map(([k,v,u,icon])=><div key={String(k)}><span>{icon}</span><strong>{v==null?'—':Math.round(Number(v))+' '+u}</strong><small>{k}</small></div>)}</div><dl><div><dt>آخر موقع GPS</dt><dd dir="ltr">{validPosition(focused)?focused.t!.record.latitude.toFixed(5)+', '+focused.t!.record.longitude.toFixed(5):'—'}</dd></div><div><dt>آخر استقبال</dt><dd>{focused.t?.receivedAt?new Date(focused.t.receivedAt).toLocaleString('ar-LY'):'—'}</dd></div><div><dt>حالة الإشارة</dt><dd>{focused.m?.cellular.signalBars==null?'—':focused.m.cellular.signalBars+' / 5'}</dd></div><div><dt>سجلات الأعطال</dt><dd>{focused.events.length+(focused.m?.diagnostic.dtcCodes.length||0)}</dd></div></dl><button className="zf-light-primary" onClick={()=>onSelect(focused.imei)}>عرض التفاصيل ←</button></>:<div className="zf-light-empty"><Car size={36}/><p>اختر مركبة لعرض بياناتها</p>{focused&&<button className="zf-light-primary" onClick={()=>setDetailOpen(true)}>إظهار التفاصيل</button>}</div>}</aside>;
 const lightCards=[{label:'إجمالي المركبات',value:visible.length,icon:<Car/>,tone:'blue'},{label:'قراءات متصلة',value:connected.length,icon:<Radio/>,tone:'green'},{label:'سجلات تحذير',value:items.filter(r=>visualStatus(r)==='warning').length,icon:<AlertTriangle/>,tone:'amber'},{label:'سجلات حرجة',value:critical.length,icon:<ShieldCheck/>,tone:'red'},{label:demoOnlyFleet?'حركة (ديمو)':'مركبات تتحرك',value:demoOnlyFleet?demoMoving.length:moving.length,icon:<Navigation/>,tone:'blue'},{label:demoOnlyFleet?'توقف (ديمو)':'مركبات متوقفة',value:demoOnlyFleet?demoRows.filter(r=>r.m?.speed.displaySpeedKmH!=null&&r.m.speed.displaySpeedKmH<=3).length:stopped.length,icon:<Pause/>,tone:'gray'},{label:'تغطية التتبع',value:coverage===null?'—':coverage+'%',icon:<MapPin/>,tone:'blue'},{label:'متوسط الوقود',value:fuel.length?Math.round(fuel.reduce((sum,v)=>sum+v,0)/fuel.length)+'%':'—',icon:<Fuel/>,tone:'blue'},{label:'خارج النطاق الجغرافي',value:outsideKpi??'—',icon:<MapPin/>,tone:'red'}];
 const demoBanner=demoOnlyFleet?<div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-medium text-blue-800" role="note">وضع العرض التجريبي — {demoRows.length} مركبات ببيانات افتراضية محفوظة · {demoMoving.length} تتحرك حسب آخر قراءة تجريبية · {demoSpeeding.length} تجاوز سرعة حسب حد {speedLimit} كم/س · {outsideKpi===null?'النطاق أو الموقع غير متاح':outsideKpi+' مركبة خارج النطاق حسب آخر قراءة تجريبية'} · لا يوجد اتصال ميداني حقيقي. اختر العمليات النفطية لعرض الأحداث والتقارير.</div>:null;
 const lightToolbar=<div className="zf-premium-toolbar"><div className="zf-premium-title"><span className="zf-premium-live"><i className={'zf-light-dot '+(connected.length?'online':'offline')}/>{demoOnlyFleet?'بيانات عرض تجريبية':connected.length?'قراءات متصلة':'آخر مواقع محفوظة'}</span><span className="zf-premium-update">تحديث كل 10 ثوانٍ</span></div><div className="zf-premium-actions">{onGeofence&&<button onClick={onGeofence}><MapPin size={16}/> النطاق الجغرافي</button>}<button disabled={!items.some(r=>r.d.demo===true)} className={simulate?'active':''} onClick={()=>setSimulate(v=>!v)}><Activity size={16}/>{simulate?'إيقاف المحاكاة':'محاكاة العرض'}</button></div>{simulate&&<p className="zf-premium-simnote">محاكاة مرئية فقط — ليست حركة حية · {Object.keys(demoRoutes).length} مسارات</p>}</div>;
 const zonePanel=<section className="rounded-2xl border border-cyan-800 bg-slate-900 p-4 space-y-3">
 <div className="flex flex-wrap justify-between items-center gap-2"><h3 className="font-bold text-xl text-cyan-300">نتائج مراقبة النطاق الجغرافي</h3><button disabled={!zone||!scopeValid||!items.length} onClick={report} className="bg-cyan-700 rounded-lg p-3 disabled:opacity-40">طباعة تقرير PDF</button><button disabled={!safetyReady||safetyBusy||!scopeValid||!!zonePick} onClick={()=>void saveSafety()} className="bg-emerald-700 rounded-lg p-3 disabled:opacity-40">حفظ النطاق والتخصيص</button><button className="bg-slate-700 rounded-lg p-3 text-red-200" onClick={()=>{setZone(null);cancelZone();setZoneNotice('تم المسح محلياً — احفظ لاعتماد الحذف')}}>مسح النطاق</button></div>
 {zone&&zone.kind!=='rectangle'&&<label>نصف القطر (متر) <input type="number" min={100} max={100000} value={zoneRadius} onChange={e=>resizeZone(Number(e.target.value))} className="bg-slate-800 rounded p-2 w-28"/></label>}
 <p className="text-sm text-slate-300">{scopeLabel} · {zone?(zone.kind==='rectangle'?'نطاق مستطيل':'نطاق دائري'):'لم يتم رسم نطاق بعد'} · تحديث كل 10 ثوانٍ</p>
 <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{[['المركبات المختارة',items.length],['داخل (حي)',zone?inside.length:'—'],['خارج (حي)',zone?outside.length:'—'],['دون موقع حي',items.length-liveLocated.length]].map(([k,v])=><div key={k} className="bg-slate-800 rounded-xl p-3"><small>{k}</small><p className="text-2xl text-cyan-300">{v}</p></div>)}</div>
 <div className="overflow-x-auto"><table className="w-full text-right text-sm whitespace-nowrap"><thead><tr>{['المركبة','السائق','حالة النطاق','وقت الموقع'].map(v=><th key={v} className="p-3">{v}</th>)}</tr></thead><tbody>{items.map(r=><tr key={r.imei} className="border-t border-slate-700"><td className="p-3">{vehicleLabel(r.imei,r.d.name).car}</td><td className="p-3">{vehicleLabel(r.imei,r.d.name).driver}</td><td className={'p-3 '+(outside.includes(r)?'text-red-300':inside.includes(r)?'text-emerald-300':'text-slate-300')}>{positionStatus(r)}</td><td className="p-3">{r.t?.record?.timestamp?new Date(r.t.record.timestamp).toLocaleString('ar-LY'):'—'}</td></tr>)}</tbody></table></div>
 <p className="text-xs text-slate-400">النتائج لحظية حسب القراءات المتاحة؛ آخر موقع محفوظ لا يمثل اتصالاً حياً.</p>{safetyStatus&&<p role="status">{safetyStatus}</p>}</section>;

 return <section dir="rtl" className={'zf-fleet-workspace '+(wall?"fixed inset-0 z-[9990] overflow-auto bg-slate-950 ":geoOnly||commandOnly?"":lightOverview?"zf-light-overview ":"zf-blue-command ")+"rounded-2xl p-4 mb-5 text-white space-y-4"}>{demoBanner}{!lightOverview&&<><div className="zf-light-heading flex items-center gap-3"><Car size={32} className="text-cyan-300"/><div><h2 className="text-2xl font-bold text-cyan-300">{commandOnly?"ZainFleet AI | غرفة القيادة المركزية":geoOnly?"إدارة النطاقات الجغرافية | Geofencing":"ZainFleet AI"}</h2><p className="text-slate-300">{geoOnly?"مراقبة حدود المواقع والمركبات المخصصة":lightOverview?"مراقبة الأسطول المباشرة":"Oil & Gas Edition — مركز القيادة والسلامة التشغيلية"}</p></div></div><p className="text-xs text-slate-400">آخر المواقع المتاحة · تحديث كل 10 ثوانٍ · البيانات التجريبية ليست اتصالاً حياً</p></>}{commandOnly?commandPanel:geoOnly?<div className="rounded-2xl border border-cyan-800 bg-slate-900 p-4 space-y-3"><h3 className="font-bold text-cyan-200">تخصيص النطاق</h3><div className="grid grid-cols-3 gap-2">{(['all','driver','group'] as const).map(mode=><button key={mode} onClick={()=>setScope(mode==='all'?{mode}:mode==='driver'?{mode,username:''}:{mode,imeis:[]})} className={'rounded-lg p-3 border '+(scope.mode===mode?'border-cyan-400 bg-cyan-900':'border-slate-700 bg-slate-800')}>{mode==='all'?'كامل الأسطول':mode==='driver'?'سائق معين':'مجموعة سيارات'}</button>)}</div>{scope.mode==='driver'&&<select aria-label="اختر السائق" className="w-full bg-slate-800 p-3 rounded-lg" value={scope.username} onChange={e=>setScope({mode:'driver',username:e.target.value})}><option value="">{driverReady?'اختر السائق':'جاري تحميل السائقين'}</option>{eligibleDrivers.map(u=><option key={u.username} value={u.username}>{u.driverName||u.displayName} ({u.devices.filter(id=>devices.some(d=>d.imei===id)).length})</option>)}</select>}{scope.mode==='group'&&<div className="space-y-2"><div className="flex gap-2"><button onClick={()=>setScope({mode:'group',imeis:devices.map(d=>d.imei)})} className="bg-slate-700 rounded p-2">اختيار الكل</button><button onClick={()=>setScope({mode:'group',imeis:[]})} className="bg-slate-700 rounded p-2">إلغاء الكل</button></div><div className="max-h-52 overflow-auto grid md:grid-cols-2 gap-2">{devices.map(d=><label key={d.imei} className="flex gap-2 items-center rounded-lg bg-slate-800 p-3"><input type="checkbox" checked={groupIds.includes(d.imei)} onChange={e=>setScope({mode:'group',imeis:e.target.checked?[...groupIds,d.imei]:groupIds.filter(id=>id!==d.imei)})}/>{vehicleLabel(d.imei,d.name).car} — {vehicleLabel(d.imei,d.name).driver}</label>)}</div></div>}<p className="text-sm text-slate-300">{visible.length} مركبة مختارة · {scopeValid?'يمكن حفظ التخصيص':'اختر سائقاً أو مركبات صالحة'}</p></div>:<>{lightOverview?lightToolbar:<>{onGeofence&&<button onClick={onGeofence} className="rounded-xl bg-cyan-700 p-3">◎ فتح إدارة النطاق الجغرافي</button>}<button className="rounded-xl bg-cyan-800 px-4 py-2" onClick={()=>setSimulate(v=>!v)}>{simulate?"إيقاف محاكاة الحركة":"تشغيل محاكاة حركة المركبات التجريبية"}</button>{simulate&&<p className="text-amber-300 text-xs">محاكاة مرئية فقط من مسارات العرض المسجلة؛ لا تُرسل كبيانات تتبع. {Object.keys(demoRoutes).length} مسارات متاحة</p>}<div className="zf-light-groups space-y-2"><h3 className="font-bold text-cyan-300">مجموعات الأسطول</h3><p className="text-xs text-slate-400">تصنيف أولي للمركبات المخصصة للعرض؛ بقية المركبات غير مصنفة</p><div className="grid grid-cols-2 gap-2">{['الكل',...groupNames].map(g=><button key={g} onClick={()=>setGroup(g)} className={'rounded-xl border p-3 text-right '+(group===g?'border-cyan-400 bg-cyan-950':'border-slate-700 bg-slate-800')}><b>{g}</b><p>{devices.filter(d=>g==='الكل'||groupOf(d.imei)===g).length} مركبة</p></button>)}</div></div></>}{lightOverview?<div className="zf-premium-kpis">{lightCards.map(k=><div className={'zf-premium-kpi '+k.tone} key={k.label} title={k.label==='خارج النطاق الجغرافي'?(demoOnlyFleet?'آخر موقع تجريبي بالنسبة للنطاق المحفوظ':'المركبات ذات موقع متصل خارج النطاق المحفوظ؛ — عند عدم توفر البيانات'):undefined}><span className="zf-premium-kpi-icon">{k.icon}</span><div><small>{k.label}</small><strong>{k.value}</strong></div></div>)}</div>:<div className="zf-blue-kpis grid grid-cols-2 lg:grid-cols-4 gap-3">{[{label:'إجمالي المركبات',value:visible.length,icon:'🚘',color:'#67e8f9'},{label:'اتصال وقراءة متاحة',value:connected.length,icon:'●',color:'#4ade80'},{label:'مركبات تتحرك',value:moving.length,icon:'➜',color:'#38bdf8'},{label:'متوقفة حسب السرعة',value:stopped.length,icon:'Ⅱ',color:'#fbbf24'},{label:'مركبات بسجلات حرجة',value:critical.length,icon:'⚠',color:'#f87171'},{label:'تغطية التتبع',value:coverage===null?'—':coverage+'%',icon:'◎',color:'#67e8f9'},{label:'المسافة المسجلة (كم)',value:distance.length?Math.round(distance.reduce((sum,d)=>sum+(d.totalDistanceKm??0),0)).toLocaleString():'—',icon:'↗',color:'#a5b4fc'},{label:'متوسط آخر مستوى وقود',value:fuel.length?Math.round(fuel.reduce((sum,v)=>sum+v,0)/fuel.length)+'%':'—',icon:'⛽',color:'#fbbf24'}].map(k=><div key={k.label} className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-950 p-4 shadow-lg"><div className="flex items-center justify-between"><small className="text-slate-300">{k.label}</small><span style={{color:k.color}}>{k.icon}</span></div><div className="text-3xl font-bold mt-2" style={{color:k.color}}>{k.value}</div></div>)}</div>}{!lightOverview&&<p className="text-xs text-slate-400">تغطية التتبع ليست جاهزية فنية. المسافة من {distance.length} مركبة والوقود من {fuel.length} مركبة؛ مستوى الخزان ليس استهلاك الوقود. السجلات الحرجة قد تكون تاريخية.</p>}</>}<div className={geoOnly?"grid gap-4":commandOnly?"grid gap-4 xl:grid-cols-[3fr_1fr]":lightOverview?"zf-light-mapgrid":"zf-blue-mapgrid grid gap-4 xl:grid-cols-[3fr_1fr]"}>{lightOverview&&fleetList}<div className={expanded?'fixed inset-0 z-[9999] bg-slate-950 p-3 flex flex-col':'zf-light-map-card rounded-2xl border border-slate-700 bg-slate-900 p-2'}><div className="zf-premium-map-header flex items-center justify-between gap-2 p-2"><div><b className="text-cyan-300">خريطة العمليات الميدانية</b><p className="text-xs text-slate-400">اسم المركبة مختصر · كبّر الخريطة لإظهار السائق · أحمر حرج / أصفر تحذير</p></div><button className="rounded-lg border border-cyan-700 px-3 py-2 text-cyan-200" onClick={()=>{if(expanded)cancelZone();setExpanded(v=>!v)}}>{lightOverview&&<Maximize2 size={16}/>} {expanded?'إغلاق التكبير':'تكبير الخريطة'}</button></div>{geoOnly&&<div className="rounded-lg border border-cyan-800 bg-slate-900 p-2 mb-2 space-y-2"><div className="flex flex-wrap items-center gap-2"><b className="text-cyan-200">رسم النطاق الجغرافي</b><button className={'rounded-lg px-3 py-2 '+(zonePick==='rectangle'?'bg-amber-600':'bg-cyan-800')} onClick={()=>startZone('rectangle')}>▭ من وإلى (مستطيل)</button><button className={'rounded-lg px-3 py-2 '+(zonePick==='circle'?'bg-amber-600':'bg-cyan-800')} onClick={()=>startZone('circle')}>◯ مركز وحدود (دائرة)</button>{zonePick&&<button className="rounded-lg bg-slate-700 px-3 py-2" onClick={cancelZone}>إلغاء الرسم</button>}{zone&&!zonePick&&<button className="rounded-lg bg-slate-700 px-3 py-2" onClick={zoomZone}>عرض الحدود</button>}<button disabled={!safetyReady||safetyBusy||!!zonePick||!scopeValid} onClick={()=>void saveSafety()} className="rounded-lg bg-emerald-700 px-3 py-2 disabled:opacity-40">حفظ</button></div><p className="text-sm text-amber-200">{zonePick?(zoneFirst?(zonePick==='rectangle'?'٢ — اختر الزاوية المقابلة على الخريطة':'٢ — اختر نقطة على محيط الدائرة'):(zonePick==='rectangle'?'١ — انقر على أول زاوية للنطاق':'١ — انقر على مركز النطاق')):zoneNotice||'اختر نوع النطاق ثم حدد نقطتين على الخريطة'}</p>{zonePick&&zoneNotice&&<p className="text-xs text-red-300">{zoneNotice}</p>}{safetyStatus&&<p role="status" className="text-xs text-cyan-200">{safetyStatus}</p>}</div>}<div ref={el} style={{height:expanded?'100%':commandOnly?'clamp(380px,60vh,780px)':'clamp(340px,48vh,580px)',flex:expanded?1:undefined,zIndex:0,borderRadius:12}}/>{lightOverview&&<div className="zf-light-map-footer"><div>{['الشوارع','الأقمار الصناعية (Satellite)','التضاريس'].map((name,i)=><button key={name} className={mapStyle===name?'active':''} onClick={()=>chooseMapStyle(name)}>{['خريطة','قمر صناعي','تضاريس'][i]}</button>)}</div><div>{[['online','متصلة'],['warning','تحذير'],['critical','حرج'],['offline','غير متصلة']].map(([k,v])=><span key={k}><i className={'zf-light-dot '+k}/>{v}</span>)}</div></div>}</div>{lightOverview&&fleetDetail}{!geoOnly&&!lightOverview&&<div className="rounded-xl bg-slate-900 p-3 max-h-[740px] overflow-auto"><h3 className="font-bold mb-3">سجل أعطال الأسطول</h3>{faults.length?faults.slice().sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical')).map((f,i)=><button key={i} className="block w-full text-right p-3 mb-2 rounded-lg bg-slate-800" onClick={()=>onSelect(f.d.imei)}><b className="text-amber-300">{f.code}</b><p>{f.description}</p><small>{vehicleLabel(f.d.imei,f.d.name).car} · {vehicleLabel(f.d.imei,f.d.name).driver}</small></button>):<p>لا توجد أعطال في السجلات المستلمة</p>}</div>}</div>{lightOverview&&<p className="zf-premium-data-note">التغطية لا تعني الجاهزية الفنية · آخر الوقود من {fuel.length} مركبة · المسافة المسجلة {distance.length?Math.round(distance.reduce((sum,d)=>sum+(d.totalDistanceKm??0),0)).toLocaleString()+' كم':'—'} · السجلات الحرجة قد تكون تاريخية.</p>}{lightOverview&&<details className="zf-light-faults"><summary>سجل أعطال الأسطول ({faults.length})</summary><div className="max-h-64 overflow-auto">{faults.map((f,i)=><button key={i} className="block w-full text-right p-2" onClick={()=>onSelect(f.d.imei)}>{f.code} — {f.description} · {vehicleLabel(f.d.imei,f.d.name).car}</button>)}{!faults.length&&<p>لا توجد أعطال في السجلات المستلمة</p>}</div></details>}{commandOnly?null:geoOnly?zonePanel:<><section className="rounded-2xl border border-cyan-800 bg-slate-900 p-4 space-y-4"><h3 className="text-xl font-bold text-cyan-300">السلامة التشغيلية HSE / IVMS</h3><div className="flex flex-wrap gap-2"><button disabled={!safetyReady||safetyBusy} onClick={()=>void saveSafety()} className="bg-cyan-700 rounded p-2 disabled:opacity-40">حفظ إعدادات السلامة والرحلة</button><button onClick={()=>void loadAudit()} className="bg-slate-700 rounded p-2">سجل التعديلات</button><span role="status">{safetyStatus}</span></div>{audit.length>0&&<div className="max-h-48 overflow-auto text-sm">{audit.map((a,i)=><p key={i}>{new Date(a.created_at).toLocaleString('ar-LY')} — {a.actor} — حد السرعة {a.settings.speedLimit}</p>)}</div>}<p className="text-xs text-slate-400">مراقبة من القراءات المتاحة فقط. احفظ إعدادات الشركة بعد تعديلها. هذه المؤشرات ليست بديلاً عن إجراءات السلامة المعتمدة.</p><div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[['تجاوز السرعة',speeding.length],['اتصال غير متاح',items.length-fresh.length],['رحلة متأخرة',journey&&Date.parse(journey.eta)<clock?'تحتاج مراجعة':'—']].map(([k,v])=><div key={k} className="rounded-xl border border-slate-700 bg-slate-800 p-3"><small>{k}</small><p className="text-2xl text-amber-300">{v}</p></div>)}</div><div className="grid md:grid-cols-2 gap-3"><div className="space-y-2"><h4 className="font-bold">حد السرعة التشغيلي</h4><input type="number" min={5} max={160} value={speedLimit} onChange={e=>setSpeedLimit(Math.max(5,Math.min(160,Number(e.target.value)||5)))} className="bg-slate-800 rounded p-2 w-24"/> كم/س{speeding.map(r=><p key={r.imei} className="text-red-300">{vehicleLabel(r.imei,r.d.name).car} — {r.m?.speed.displaySpeedKmH} كم/س</p>)}</div><div className="space-y-2"><h4 className="font-bold">النطاق الجغرافي</h4><p className="text-sm text-slate-300">إدارة الحدود وتخصيص المركبات متاحة في الشاشة المستقلة.</p>{onGeofence&&<button className="bg-cyan-800 rounded p-2" onClick={onGeofence}>فتح Geofencing</button>}</div></div><div className="border-t border-slate-700 pt-3 space-y-2"><h4 className="font-bold text-cyan-200">متابعة رحلة ميدانية</h4><div className="flex flex-wrap gap-2"><select className="bg-slate-800 rounded p-2" value={journeyImei} onChange={e=>setJourneyImei(e.target.value)}><option value="">اختر المركبة</option>{devices.map(d=><option key={d.imei} value={d.imei}>{vehicleLabel(d.imei,d.name).car}</option>)}</select><input className="bg-slate-800 rounded p-2" placeholder="الوجهة / الحقل" value={destination} onChange={e=>setDestination(e.target.value)}/><input aria-label="موعد الوصول المتوقع" type="datetime-local" className="bg-slate-800 rounded p-2" value={eta} onChange={e=>setEta(e.target.value)}/><button disabled={!journeyImei||!destination.trim()||!eta||!Number.isFinite(Date.parse(eta))} className="bg-cyan-800 rounded p-2 disabled:opacity-40" onClick={()=>setJourney({imei:journeyImei,destination:destination.trim(),eta})}>بدء متابعة</button></div>{journey&&<div className="bg-slate-800 rounded p-3"><p>{vehicleLabel(journey.imei,journeyDevice?.name).car} ← {journey.destination}</p><p>الوصول المتوقع: {new Date(journey.eta).toLocaleString('ar-LY')}</p><p className="text-amber-300">{!journeyDevice?.connected?'الاتصال غير متاح · ':''}{Date.parse(journey.eta)<clock?'تجاوز الموعد المتوقع — تحقق من الوصول':'الموعد لم يحن'}</p><button className="text-cyan-300" onClick={()=>setJourney(null)}>إنهاء المتابعة يدوياً</button></div>}</div></section><div className="zf-blue-table"><h3 className="text-cyan-200 font-bold p-3">المركبات — آخر القراءات</h3><div className="overflow-x-auto"><table className="w-full text-sm text-right whitespace-nowrap"><thead><tr>{['المركبة','السائق','الاتصال','السرعة','الحرارة','الوقود','الأعطال'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{items.map(r=><tr key={r.imei}><td className="p-3"><button className="text-cyan-200 font-bold" onClick={()=>onSelect(r.imei)}>🚘 {vehicleLabel(r.imei,r.d.name).car}</button></td><td className="p-3">{vehicleLabel(r.imei,r.d.name).driver}</td><td className="p-3" style={{color:r.d.connected?'#4ade80':'#94a3b8'}}>● {r.d.connected?'متصلة':'غير متصلة'}</td><td className="p-3">{r.m?.speed.displaySpeedKmH??'—'} كم/س</td><td className="p-3">{r.m?.engine.coolantTempC??'—'}°</td><td className="p-3">{r.m?.fuel.levelPercent==null?'—':r.m.fuel.levelPercent+'%'}</td><td className="p-3 text-amber-300">{r.events.length+(r.m?.diagnostic.dtcCodes?.length||0)}</td></tr>)}</tbody></table></div></div></>}</section>;
}

function VehicleTrackingReport({imei}:{imei:string}){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const print=async()=>{if(from&&to&&from>to){setMessage('تحقق من الفترة');return}const w=window.open('','_blank');if(!w){setMessage('اسمح بفتح نافذة الطباعة');return}w.opener=null;setBusy(true);try{const q=new URLSearchParams({limit:'5000'});if(from)q.set('from',new Date(from).toISOString());if(to)q.set('to',new Date(to+'T23:59:59').toISOString());const [h,e]=await Promise.all([fetch('/api/devices/'+imei+'/history?'+q),fetch('/api/smart-fleet/'+imei)]);if(!h.ok||!e.ok)throw Error('تعذر تحميل السجلات');const history:TelemetrySnapshot[]=await h.json();const events=(await e.json()).events as {observed_at:string;code:string;description:string;severity:string}[];const esc=(v:unknown)=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c));const tr=(cells:unknown[])=>'<tr>'+cells.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>';const selected=events.filter(f=>(!from||new Date(f.observed_at)>=new Date(from))&&(!to||new Date(f.observed_at)<=new Date(to+'T23:59:59')));w.document.write('<html lang="ar" dir="rtl"><meta charset="utf-8"><style>@page{size:A4;margin:12mm}body{font:12px Arial}table{width:100%;border-collapse:collapse}td,th{border:1px solid #aaa;padding:6px}thead{display:table-header-group}tr{break-inside:avoid}h1{color:#075985}</style><h1>ZainFleet | تقرير حركة المركبة والأعطال</h1><p>IMEI: '+esc(imei)+' | '+esc(from||'البداية')+' - '+esc(to||'الآن')+'</p><p>حد العرض: آخر 5000 نقطة تتبع وآخر 200 سجل عطل. البيانات التجريبية مميزة في وصف العطل.</p><h2>سجل الحركة ('+history.length+')</h2><table><thead><tr><th>التوقيت</th><th>خط العرض</th><th>خط الطول</th><th>السرعة كم/س</th></tr></thead><tbody>'+history.map(h=>tr([h.record.timestamp,h.record.latitude,h.record.longitude,h.record.speed])).join('')+'</tbody></table><h2>سجل الأعطال ('+selected.length+')</h2><table><thead><tr><th>التوقيت</th><th>الرمز</th><th>الوصف</th><th>الخطورة</th></tr></thead><tbody>'+selected.map(f=>tr([f.observed_at,f.code,f.description,f.severity])).join('')+'</tbody></table></html>');w.document.close();w.focus();w.print();setMessage('اختر حفظ PDF في نافذة الطباعة')}catch(e){w.close();setMessage(String(e))}finally{setBusy(false)}};
 return <section dir="rtl" className="rounded-xl bg-slate-800 text-white p-4 my-4"><h3 className="font-bold">تقرير PDF — حركة التتبع والأعطال</h3><div className="flex flex-wrap gap-3 my-3"><label>من <input className="bg-slate-900 p-2" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>إلى <input className="bg-slate-900 p-2" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></div><button disabled={busy} className="bg-cyan-700 rounded-xl px-4 py-3" onClick={()=>void print()}> {busy?'تحميل السجلات…':'طباعة / حفظ PDF'}</button><p>{message}</p></section>
}

function CompanyVehicleDetail({device,onBack}:{device:DeviceInfo;onBack:()=>void}){
 const [driver,setDriver]=useState<{displayName:string;driverName?:string;phone?:string;vehicleType?:string;chassisNumber?:string;plateNumber?:string}|null>(null);
 const [history,setHistory]=useState<TelemetrySnapshot[]>([]);
 const [latest,setLatest]=useState<TelemetrySnapshot|null>(null);
 useEffect(()=>{let active=true,busy=false;setLatest(null);const load=async()=>{if(busy)return;busy=true;try{const r=await fetch('/api/devices/'+device.imei+'/latest',{cache:'no-store'});const value=r.ok?await r.json():null;if(active)setLatest(value)}catch{if(active)setLatest(null)}finally{busy=false}};void load();const timer=setInterval(load,2000);return()=>{active=false;clearInterval(timer)}},[device.imei]);
 const metrics=React.useMemo(()=>{try{return latest?.imei===device.imei&&latest.record?decodeCanMetrics(latest.record):null}catch{return null}},[latest,device.imei]);
 const [error,setError]=useState('');
 const el=React.useRef<HTMLDivElement>(null);
 useEffect(()=>{let active=true;const load=async()=>{try{const [u,h]=await Promise.all([fetch('/api/admin/users'),fetch('/api/devices/'+device.imei+'/history?limit=1000')]);if(!u.ok||!h.ok)throw Error('تعذر تحميل بيانات السائق أو الحركة');const [a,b]=await Promise.all([u.json(),h.json()]);if(active){setDriver((a.users||[]).find((x:{devices:string[]})=>x.devices.includes(device.imei))||null);setHistory(Array.isArray(b)?b:[]);setError('')}}catch(e){if(active)setError(String(e))}};void load();const timer=setInterval(load,10000);return()=>{active=false;clearInterval(timer)}},[device.imei]);
 useEffect(()=>{if(!el.current)return;const m=L.map(el.current).setView([32.8872,13.2084],11);L.control.layers({'التضاريس':L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxNativeZoom:17,maxZoom:19,attribution:'© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)'}),'الشوارع':L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(m),'الأقمار الصناعية (Satellite)':L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics and the GIS User Community'})},{},{position:'topright'}).addTo(m);const points=history.slice().sort((a,b)=>a.record.timestampMs-b.record.timestampMs).map(h=>[h.record.latitude,h.record.longitude] as L.LatLngTuple).filter(p=>Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180&&(p[0]!==0||p[1]!==0));if(points.length){L.polyline(points,{color:'#0891b2',weight:5}).addTo(m);L.circleMarker(points[points.length-1],{radius:10,color:'#fff',fillColor:'#0891b2',fillOpacity:1}).addTo(m);m.fitBounds(L.latLngBounds(points),{padding:[30,30],maxZoom:16})}return()=>{m.remove()}},[history]);
 const title=driver?.vehicleType||device.name||device.imei;
 const art=fleetVehicleArt(title);
 const online=Boolean(device.connected&&latest&&!latest.isStale&&!device.demo);
 const fields=[{label:'رقم الجهاز (IMEI)',value:device.imei,icon:Radio,ltr:true},{label:'السائق',value:driver?.driverName||driver?.displayName,icon:Users},{label:'رقم الهاتف',value:driver?.phone,icon:Radio,ltr:true},{label:'رقم الهيكل (VIN)',value:driver?.chassisNumber,icon:Car,ltr:true},{label:'رقم اللوحة',value:driver?.plateNumber,icon:ShieldCheck},{label:'آخر قراءة',value:latest?new Date(latest.receivedAt).toLocaleString('ar-LY'):null,icon:Activity}];
 return <section dir="rtl" className="zf-detail-v2 space-y-4"><div className="zf-detail-toolbar"><button type="button" onClick={onBack}>← العودة إلى الأسطول</button><span>ملف المركبة</span></div><div className="zf-detail-hero"><div><small>بيانات المركبة</small><h2>{title}</h2><span className={'zf-detail-status '+(online?'online':'offline')}><i/>{device.demo?'بيانات عرض · غير متصلة':online?'متصلة الآن':'غير متصلة'}</span></div><div className="zf-detail-art">{art?<img src={art} alt="صورة توضيحية لطراز المركبة"/>:<Car size={70}/>}</div></div><div className="zf-detail-fields"><h3><Car size={20}/> معلومات المركبة والسائق</h3><div className="zf-detail-field-grid">{fields.map(f=><div className="zf-detail-field" key={f.label}><span className="zf-detail-field-icon"><f.icon size={19}/></span><div><small>{f.label}</small><strong dir={f.ltr?'ltr':'auto'}>{f.value||'غير مسجل'}</strong></div></div>)}</div></div><article className="zf-detail-panel"><h3><Gauge size={21}/> عداد المركبة والقراءات الفنية</h3><p className="zf-detail-note">{device.demo?'قراءات تجريبية محفوظة':online?'قراءات متصلة':'آخر بيانات محفوظة / غير متصلة'}</p><InstrumentCluster blueTheme speed={metrics?.speed.displaySpeedKmH??null} rpm={metrics?.engine.rpm??null} fuel={metrics?.fuel.levelPercent??null} temperature={metrics?.engine.coolantTempC??null} odometer={metrics?.odometer.totalKm??null} trip={metrics?.odometer.tripKm??null} connected={Boolean(device.connected&&latest&&!latest.isStale)}/></article><article className="zf-detail-panel"><h3><MapPin size={21}/> مسار حركة المركبة المختارة</h3><div ref={el} style={{height:320,zIndex:0,borderRadius:12}}/><p className="zf-detail-note">{history.length} نقطة تتبع محفوظة · {online?'متصلة':'آخر بيانات محفوظة'}</p>{error&&<p className="zf-detail-error">{error}</p>}</article><CompanyFleetOverview devices={[device]} onSelect={()=>{}}/><VehicleTrackingReport imei={device.imei}/></section>
}

const DashboardApp: React.FC<{onLogout: () => void; role: 'admin'|'company_admin'|'employee'|'user'; displayName: string}> = ({onLogout,role,displayName}) => {
  const [showCompanyVehicle,setShowCompanyVehicle]=useState(false);
  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get('notifications')==='1'){
      setCurrentTab('alerts');const url=new URL(window.location.href);url.searchParams.delete('notifications');window.history.replaceState(null,'',url.href);
    }
    if(!('serviceWorker' in navigator))return;
    const receive=(e:MessageEvent)=>{if(e.data?.type==='ZF_OPEN_NOTIFICATIONS')setCurrentTab('alerts')};
    navigator.serviceWorker.addEventListener('message',receive);
    return()=>navigator.serviceWorker.removeEventListener('message',receive);
  },[]);

  const [profileOpen,setProfileOpen]=useState(false);
  const roleLabel = role==='admin'?'المدير العام':role==='company_admin'?'مدير الشركة':role==='employee'?'موظف الشركة':'مستخدم عادي';
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedImei, setSelectedImei] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [serverHealthy, setServerHealthy] = useState<boolean>(true);
  const [isLoadingTelemetry, setIsLoadingTelemetry] = useState<boolean>(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [showManageModal, setShowManageModal] = useState<boolean>(false);

  const isAr = lang === 'ar';

  // Check health endpoint
  const checkHealth = useCallback(async () => {
    try {
      const res = await fetch('/health');
      if (res.ok) {
        setServerHealthy(true);
      } else {
        setServerHealthy(false);
      }
    } catch {
      setServerHealthy(false);
    }
  }, []);

  // Fetch real connected devices from persistent server
  const fetchDevices = useCallback(async () => {
    try {
      const res = await fetch('/api/devices');
      if (res.ok) {
        const data: DeviceInfo[] = await res.json();
        setDevices(data);
        if (data.length > 0) {
          setSelectedImei((prev) => (prev && data.some((d) => d.imei === prev) ? prev : data[0].imei));
        } else {
          setSelectedImei(null);
        }
      }
    } catch {
      // Quiet fallback
    }
  }, []);

  // Fetch latest telemetry for selected device
  const fetchTelemetry = useCallback(async (imei: string) => {
    setIsLoadingTelemetry(true);
    try {
      const res = await fetch(`/api/devices/${imei}/latest`);
      if (res.ok) {
        const data: TelemetrySnapshot = await res.json();
        setTelemetry(data);
      } else {
        setTelemetry(null);
      }
    } catch {
      setTelemetry(null);
    } finally {
      setIsLoadingTelemetry(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    checkHealth();
    fetchDevices();
  }, [checkHealth, fetchDevices]);

  // Load telemetry when selected IMEI changes
  useEffect(() => {
    if (selectedImei) {
      fetchTelemetry(selectedImei);
    } else {
      setTelemetry(null);
    }
  }, [selectedImei, fetchTelemetry]);

  // Refresh active telemetry every two seconds; independent of the tracker TCP
  // upload cadence. Do not issue overlapping HTTP polls to a slow Railway instance.
  useEffect(() => {
    let polling = false;
    let disposed = false;
    const refresh = async () => {
      if (polling || disposed || document.visibilityState === 'hidden') return;
      polling = true;
      try {
        await Promise.all([
          fetchDevices(),
          selectedImei ? fetchTelemetry(selectedImei) : Promise.resolve(),
          checkHealth(),
        ]);
      } finally {
        polling = false;
      }
    };
    const interval = window.setInterval(() => { void refresh(); }, 2000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const onOnline = () => { void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [fetchDevices, fetchTelemetry, selectedImei, checkHealth]);

  const selectedDevice = devices.find((d) => d.imei === selectedImei) || null;
  const hasRecentAvl = Boolean(selectedDevice?.lastPacketAt && Date.now() - new Date(selectedDevice.lastPacketAt).getTime() < 15 * 60 * 1000);
  const deviceStatusLabel = selectedDevice?.connected ? (isAr ? 'TCP متصل الآن' : 'TCP connected') : hasRecentAvl ? (isAr ? 'بيانات حديثة — TCP مغلق' : 'Recent AVL — TCP closed') : (isAr ? 'لا يوجد اتصال TCP حالياً' : 'No active TCP connection');

  // Vehicle custom friendly name per IMEI
  const [customNames, setCustomNames] = useState<Record<string, string>>(() => {
    try {
      const stored = localStorage.getItem('zainfleet_vehicle_names');
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const vehicleName = useMemo(() => {
    if (!selectedDevice) return 'Toyota Fortuner';
    if (customNames[selectedDevice.imei]) return customNames[selectedDevice.imei];
    return selectedDevice.name || 'Toyota Fortuner';
  }, [selectedDevice, customNames]);

  const handleUpdateVehicleName = (newName: string) => {
    if (!selectedDevice) return;
    const updated = { ...customNames, [selectedDevice.imei]: newName };
    setCustomNames(updated);
    try {
      localStorage.setItem('zainfleet_vehicle_names', JSON.stringify(updated));
    } catch {}
  };

  const [faultFilter,setFaultFilter]=useState('all');
  const [faultSearch,setFaultSearch]=useState('');
  const [fleetFaults,setFleetFaults]=useState<{imei:string;id:string;code?:string;description?:string;severity?:string;observed_at?:string}[]>([]);
  const faultIds=devices.map(d=>d.imei).join(',');
  useEffect(()=>{let active=true,busy=false;setFleetFaults([]);const load=async()=>{if(busy)return;busy=true;try{const rows=await Promise.all(faultIds.split(',').filter(Boolean).map(async imei=>{try{const r=await fetch('/api/smart-fleet/'+encodeURIComponent(imei),{cache:'no-store'});if(!r.ok)return [];const d=await r.json();return (Array.isArray(d.events)?d.events:[]).map((e:any)=>({...e,imei}));}catch{return []}}));if(active)setFleetFaults(rows.flat())}finally{busy=false}};void load();const timer=setInterval(load,10000);return()=>{active=false;clearInterval(timer)}},[faultIds]);
  // Compute active alerts count
  const unreadAlertsCount = useMemo(() => {
    let count = 0;
    if (telemetry?.record) {
      const metrics = decodeCanMetrics(telemetry.record);
      count += generateVehicleAlerts(metrics).length;
    }
    if (selectedDevice && !selectedDevice.connected) {
      count += 1;
    }
    return count+fleetFaults.length;
  }, [telemetry, selectedDevice,fleetFaults]);

  const liveMetrics = useMemo(() => telemetry?.record && telemetry.imei===selectedImei ? decodeCanMetrics(telemetry.record) : null, [telemetry,selectedImei]);
  const gaugeSpeed = liveMetrics?.speed.displaySpeedKmH ?? null;
  const gaugeRpm = liveMetrics?.engine.rpm ?? null;
  const gaugeFuel = liveMetrics?.fuel.levelPercent ?? null;
  const fuelLiters = liveMetrics?.fuel.levelLiters ?? null;
  const speedSweep = gaugeSpeed === null ? 0 : Math.max(0, Math.min(100, gaugeSpeed / 220 * 100));
  const rpmSweep = gaugeRpm === null ? 0 : Math.max(0, Math.min(100, gaugeRpm / 8000 * 100));
  const fuelSweep = gaugeFuel === null ? 0 : Math.max(0, Math.min(100, gaugeFuel));

  // Safe device management delete
  const handleDeleteDevice = async (imei: string) => {
    if (!window.confirm(isAr ? 'هل أنت متأكد من مسح سجلات هذه السيارة؟' : 'Are you sure you want to clear this vehicle data?')) {
      return;
    }
    try {
      await fetch(`/api/devices/${imei}`, { method: 'DELETE' });
      setShowManageModal(false);
      fetchDevices();
    } catch {}
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className={'zf-fleet-shell zf-reference-shell min-h-screen flex flex-col font-sans pb-16 lg:pb-0 zf-light-shell zf-daylight-shell'+(role==='company_admin'&&currentTab==='dashboard'&&!showCompanyVehicle?' zf-overview-page':'')}
    >
      {/* Top Navbar */}
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        serverHealthy={serverHealthy}
        activeDevice={selectedDevice}
        vehicleName={vehicleName}
        unreadAlertsCount={unreadAlertsCount}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        lang={lang}
        setLang={setLang}
      />

      {/* Mobile Slide-Out Drawer matching Screen 8 in Mockup */}
      <MobileDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        device={selectedDevice}
        vehicleName={vehicleName}
        unreadAlertsCount={unreadAlertsCount}
        serverHealthy={serverHealthy}
        lang={lang}
        setLang={setLang}
      />

      {/* Main Container */}
      <main className="zf-page zf-fleet-page zf-reference-page flex-1 w-full mx-auto p-4 sm:p-6 lg:p-8">

        {/* Compact mobile top navigation, separate from the desktop toolbar. */}
        <header className="zf-mobile-topnav" dir={isAr ? 'rtl' : 'ltr'}>
          <button type="button" className="zf-mobile-brand" onClick={() => setCurrentTab('dashboard')} aria-label={isAr ? 'الرئيسية' : 'Home'}>
            <Car size={22} />
            <span><strong>ZainFleet AI</strong><small>{isAr ? 'إدارة الأسطول الذكية' : 'Smart fleet management'}</small></span>
          </button>
          <div className="zf-mobile-top-actions">{(role==='admin'||role==='company_admin')&&<button type="button" onClick={()=>setCurrentTab('access-control')} aria-label="إدارة المستخدمين" title="إدارة المستخدمين"><Users size={19}/></button>}
            <button type="button" className={currentTab === 'map' ? 'active' : ''} onClick={() => setCurrentTab('map')} aria-label={isAr ? 'التتبع المباشر' : 'Live map'} title={isAr ? 'التتبع المباشر' : 'Live map'}><Radio size={19} /></button>
            <button type="button" className={currentTab === 'alerts' ? 'active zf-mobile-alert-btn' : 'zf-mobile-alert-btn'} onClick={() => setCurrentTab('alerts')} aria-label={isAr ? 'التنبيهات' : 'Alerts'} title={isAr ? 'التنبيهات' : 'Alerts'}><Bell size={19} />{unreadAlertsCount > 0 && <i>{unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}</i>}</button>
            <button type="button" onClick={() => setProfileOpen(true)} aria-label="الملف الشخصي" title="الملف الشخصي"><Settings size={19} /></button>
            <button type="button" className="zf-mobile-logout" onClick={onLogout} title={isAr ? 'تسجيل الخروج' : 'Log out'}><LogOut size={17} /><span>{isAr ? 'خروج' : 'Logout'}</span></button>
          </div>
        </header>
        <div className="zf-login-toolbar"><span>FMB140 • ADMIN CONSOLE</span><button type="button" onClick={onLogout}><LogOut size={15} /> تسجيل الخروج</button></div>

        <div className="zf-pixel-topbar">
          <div className="zf-pixel-brand"><Car size={46}/><strong>ZainFleet <em>AI</em></strong><small>إدارة وتتبع الأسطول الذكي</small></div>
          {<h1 className="zf-daylight-title">{currentTab==='dashboard'?(role==='company_admin'?(showCompanyVehicle?'تفاصيل المركبة':'مراقبة الأسطول المباشرة'):'لوحة التحكم — '+roleLabel):({map:'التتبع المباشر',alerts:'التنبيهات والأعطال',geofence:'النطاقات الجغرافية', 'oil-operations':'العمليات النفطية','command-center':'غرفة القيادة المركزية','smart-fleet':'الصيانة الذكية',diagnostics:'التشخيص الفني',trips:'الرحلات','fleet-reports':'التقارير',users:'المستخدمون','access-control':'إدارة المستخدمين','vehicle-profiles':'إدارة المركبات',vehicle:'الحالة الفنية',sensors:'الإعدادات'} as Record<string,string>)[currentTab]||'ZainFleet AI'}</h1>}
          <nav aria-label="التنقل الرئيسي">{([['dashboard','الرئيسية','⌂'],['map','التتبع المباشر','◎'],['vehicle-profiles','المركبات','▣'],['alerts','التنبيهات','♧'],['smart-fleet','الصيانة الذكية','⚒'],['diagnostics','الأعطال','⚒'],['trips','الرحلات','▤'],['fleet-reports','تقارير PDF','▤'],['geofence','النطاق الجغرافي','◎'],['command-center','غرفة القيادة','▣'],['oil-operations','العمليات النفطية','◈'],['users','المستخدمون','♙'],['sensors','الإعدادات','⚙']] as const).filter(([tab])=>(tab==='geofence'||tab==='command-center'||tab==='oil-operations')?role==='company_admin':(tab!=='users'&&tab!=='vehicle-profiles')||role!=='user').map(([tab,label,icon])=><button type="button" key={tab} className={currentTab===tab?'active':''} onClick={()=>setCurrentTab(tab)}><b>{icon}</b><span>{label}</span>{tab==='alerts'&&unreadAlertsCount>0&&<i>{unreadAlertsCount}</i>}</button>)}</nav>
          <div className="zf-pixel-account"><button type="button" onClick={()=>setProfileOpen(true)} title="الملف الشخصي">{displayName||roleLabel}</button><button type="button" onClick={onLogout} title="تسجيل الخروج"><LogOut size={18}/></button></div>
        </div>
        <div className="zf-ref-shell">
          <aside className="zf-ref-menu zf-pixel-sidebar" aria-label="لوحات التحكم">
            <h3>لوحات التحكم حسب الصلاحيات</h3>
            <button type="button" className={role==='admin'?'zf-pixel-role selected':'zf-pixel-role'} onClick={()=>setCurrentTab('dashboard')}><span>♛</span><strong>المدير العام<small>لوحة شاملة لجميع الشركات والمركبات</small></strong></button>
            <button type="button" className={role==='company_admin'?'zf-pixel-role selected':'zf-pixel-role'} onClick={()=>setCurrentTab(role==='user'?'dashboard':'vehicle-profiles')}><span>▥</span><strong>مدير شركة<small>إدارة مركبات الشركة والتقارير</small></strong></button>
            <button type="button" className={role==='user'?'zf-pixel-role selected':'zf-pixel-role'} onClick={()=>setCurrentTab('map')}><span>♟</span><strong>مستخدم عادي<small>تتبع المركبات المصرح بها</small></strong></button>
            <div className="zf-pixel-side-bottom"><Radio size={48}/><strong>ZAINFLEET</strong><small>GPS • CAN • FLEET</small></div>
          </aside>
          <div className="zf-ref-workspace">
            <div className="zf-ref-title"><span>♛</span> لوحة التحكم - {roleLabel}</div>
 <section className="zf-quick-nav my-3 rounded-2xl border border-slate-700 bg-slate-900 p-3 text-slate-100" dir="rtl">
 <div className="flex items-center justify-between gap-2 mb-3"><strong>ZainFleet AI</strong><span className="text-xs text-cyan-300">{devices.length} مركبة مسجلة</span></div>
 <label className="block text-xs text-slate-400 mb-1">المركبة المختارة</label>
 <select aria-label="اختيار المركبة" className="w-full rounded-xl border border-slate-600 bg-slate-800 p-3 text-white" value={selectedImei||''} onChange={e=>setSelectedImei(e.target.value||null)}><option value="">اختر مركبة</option>{devices.map(d=><option key={d.imei} value={d.imei}>{customNames[d.imei]||d.name||d.imei} — {d.connected?'متصلة':'غير متصلة'}</option>)}</select>
 <nav className="grid grid-cols-3 gap-2 mt-3">{[['dashboard','الرئيسية'],...(role==='company_admin'?[['access-control','إدارة المستخدمين'],['geofence','النطاق الجغرافي'],['command-center','غرفة القيادة'],['oil-operations','العمليات النفطية']]:[]),['smart-fleet','الصيانة'],['vehicle','الحالة الفنية'],['map','التتبع'],['alerts','التنبيهات'],['trips','الرحلات'],['fleet-reports','تقارير PDF']].map(([tab,label])=><button key={tab} type="button" onClick={()=>{if(tab==='dashboard')setShowCompanyVehicle(false);setCurrentTab(tab)}} className={'rounded-xl border p-2 text-xs font-bold '+(currentTab===tab?'border-cyan-400 bg-cyan-900 text-white':'border-slate-700 bg-slate-800 text-slate-200')}>{label}</button>)}</nav>
 </section>
            {role==='company_admin'&&currentTab==='dashboard'&&showCompanyVehicle&&devices.find(d=>d.imei===selectedImei)&&<CompanyVehicleDetail key={selectedImei} device={devices.find(d=>d.imei===selectedImei)!} onBack={()=>{setShowCompanyVehicle(false);window.scrollTo(0,0)}}/>}
{role==='company_admin'&&currentTab==='oil-operations'&&<OilOperations devices={devices} onBack={()=>{setShowCompanyVehicle(false);setCurrentTab('dashboard')}}/>}
{role==='company_admin'&&currentTab==='command-center'&&<CompanyFleetOverview key="command-center" commandOnly devices={devices} onBack={()=>{setShowCompanyVehicle(false);setCurrentTab('dashboard')}} onGeofence={()=>setCurrentTab('geofence')} onSelect={id=>{setSelectedImei(id);setShowCompanyVehicle(true);setCurrentTab('dashboard');window.scrollTo(0,0)}}/>}
{role==='company_admin'&&currentTab==='geofence'&&<CompanyFleetOverview key="geofence" geoOnly devices={devices} onSelect={()=>{}}/>}
{role==='company_admin'&&currentTab==='dashboard'&&!showCompanyVehicle&&<CompanyFleetOverview devices={devices} onGeofence={()=>{setCurrentTab('geofence');window.scrollTo(0,0)}} onSelect={id=>{setSelectedImei(id);setShowCompanyVehicle(true);setCurrentTab('dashboard');window.scrollTo(0,0)}}/>}
            {currentTab==='dashboard' && <><div className="zf-legacy-overview" style={{background:'#0b1220',padding:12,borderRadius:12}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12,color:'#e2e8f0'}}><strong style={{fontSize:20}}>Fleet Overview | نظرة عامة</strong><small style={{color:'#60a5fa'}}>واجهة 2.1</small></div>

{false&&role==='company_admin'&&showCompanyVehicle&&<div className="flex flex-wrap gap-2 mb-4"><button className="bg-cyan-700 text-white rounded-xl p-3" onClick={()=>setShowCompanyVehicle(false)}>رجوع إلى خريطة الأسطول</button><button className="bg-slate-700 text-white rounded-xl p-3" onClick={()=>setCurrentTab('access-control')}>إدارة المستخدمين</button></div>}
{role!=='company_admin'&&<><section dir="rtl" className="rounded-xl border border-slate-700 bg-[#101827] p-4 mb-5 text-white shadow-lg">
<div className="flex flex-wrap justify-between items-center gap-3 mb-5"><div><p className="text-xs tracking-widest text-cyan-300">ZAINFLEET AI</p><h2 className="text-2xl font-bold">مركز قيادة الأسطول</h2><p className="text-sm text-slate-400">مراقبة الاتصال والحالة التشغيلية</p></div><span className="rounded-full border border-cyan-800 px-3 py-2 text-xs">{serverHealthy?'الخادم يستجيب':'الخادم غير متاح'}</span></div>
<div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['المركبات المسجلة',devices.length],['المتصلة',devices.filter(d=>d.connected).length],['غير المتصلة',devices.filter(d=>!d.connected).length],['تنبيهات المركبة المختارة',selectedDevice&&telemetry?.imei===selectedDevice.imei?unreadAlertsCount:'—']].map(([label,value])=><div key={label} className="rounded-lg border border-slate-700 bg-[#1b2637] p-4"><p className="text-xs text-slate-400">{label}</p><strong className="text-3xl text-cyan-300">{value}</strong></div>)}</div>
<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">{[['diagnostics','التشخيص الفني'],['smart-fleet','الصيانة'],['map','التتبع المباشر'],['fleet-reports','تقارير PDF']].map(([tab,label])=><button key={tab} type="button" onClick={()=>setCurrentTab(tab)} className="rounded-xl border border-cyan-900 bg-slate-800 p-3 text-sm text-white">{label}</button>)}</div>
</section>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 340px),1fr))',gap:14,alignItems:'start'}}>
<div style={{display:'grid',gap:14,minWidth:0}}><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-map">
                  <header><span>التتبع المباشر</span><b className={selectedDevice?.connected?'zf-pixel-live':'zf-pixel-muted'}>{selectedDevice?.connected?'● مباشر':'○ غير متصل'}</b></header>
                  <div className="zf-pixel-map-content">{selectedDevice?<TripMap device={selectedDevice} latestTelemetry={telemetry?.imei===selectedDevice.imei?telemetry:null} lang={lang}/>:<div className="zf-pixel-empty">لا توجد مركبات مرتبطة بهذا الحساب</div>}</div>
                  <div className="zf-pixel-map-overlay"><span>{vehicleName}</span><strong>{gaugeSpeed===null?'—':Math.round(gaugeSpeed)+' كم/س'}</strong></div>
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-trip">
                  <header>معلومات الرحلة الحالية</header>
                  <div className="zf-pixel-metrics"><article><span>◷</span><small>آخر استقبال</small><b>{telemetry?.receivedAt?new Date(telemetry.receivedAt).toLocaleTimeString('ar-LY'):'—'}</b></article><article><span>⌁</span><small>المسافة</small><b>{liveMetrics?.odometer.tripKm==null?'—':liveMetrics.odometer.tripKm.toFixed(1)+' كم'}</b></article><article><span>◉</span><small>السرعة الحالية</small><b>{gaugeSpeed===null?'—':Math.round(gaugeSpeed)+' كم/س'}</b></article></div>
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-doors">
                  <header><span>حالة الأبواب والشبابيك</span><LockKeyhole size={18}/></header>
                  <div className="zf-pixel-doors-body">
                    <div className="zf-pixel-door-list">{[['الباب الأمامي الأيسر',liveMetrics?.comfort.doors.driverOpen],['الباب الأمامي الأيمن',liveMetrics?.comfort.doors.passengerOpen],['الباب الخلفي الأيسر',liveMetrics?.comfort.doors.rearLeftOpen],['الباب الخلفي الأيمن',liveMetrics?.comfort.doors.rearRightOpen],['غطاء المحرك',liveMetrics?.comfort.doors.hoodOpen],['صندوق الأمتعة',liveMetrics?.comfort.doors.trunkOpen]].map(([name,open],i)=><div key={i}><span>{name}</span><b className={!liveMetrics?.comfort.hasDoorData?'unknown':open?'open':'closed'}>{!liveMetrics?.comfort.hasDoorData?'غير متاح':open?'مفتوح':'مغلق'}</b></div>)}</div>
                    <div className="zf-pixel-topcar"><Car size={90} strokeWidth={1.1}/><small>قراءات CAN</small></div>
                    <div className="zf-pixel-window-list"><span>النافذة الأمامية اليسرى <b>غير متاح</b></span><span>النافذة الأمامية اليمنى <b>غير متاح</b></span><span>النافذة الخلفية اليسرى <b>غير متاح</b></span><span>النافذة الخلفية اليمنى <b>غير متاح</b></span></div>
                  </div>
                </section></div>
<div style={{display:'grid',gap:14,minWidth:0}}><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-gauges">
                  <header><span>العداد الرسمي للسيارة</span><Car size={19}/></header>
                  <InstrumentCluster speed={gaugeSpeed} rpm={gaugeRpm} fuel={gaugeFuel} temperature={liveMetrics?.engine.coolantTempC ?? null} odometer={liveMetrics?.odometer.totalKm ?? null} trip={liveMetrics?.odometer.tripKm ?? null} connected={Boolean(selectedDevice?.connected)} />
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-health">
                  <header><span>حالة السيارة العامة</span><b className={selectedDevice?.connected?'zf-pixel-live':'zf-pixel-muted'}>{selectedDevice?.connected?'● متصلة':'○ غير متصلة'}</b></header>
                  <div className="zf-pixel-metrics"><article><span>⚡</span><small>البطارية</small><b>{liveMetrics?.electrical.vehicleVoltageV==null?'—':liveMetrics.electrical.vehicleVoltageV.toFixed(1)+' V'}</b></article><article><span>♨</span><small>حرارة المحرك</small><b>{liveMetrics?.engine.coolantTempC==null?'—':liveMetrics.engine.coolantTempC+'°C'}</b></article><article><span>⛽</span><small>الوقود</small><b>{gaugeFuel!==null?Math.round(gaugeFuel)+'%':fuelLiters!==null?fuelLiters.toFixed(1)+' لتر':'غير متاح'}</b></article><article><span>⚙</span><small>المحرك</small><b>{liveMetrics?.ignition.verified?(liveMetrics.ignition.isOn?'يعمل':'متوقف'):'غير متاح'}</b></article></div>
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-faults">
                  <header><span>أخطاء السيارة (OBD)</span><b className="zf-pixel-warn">⚠</b></header>
                  <div className="zf-pixel-fault-list">{liveMetrics?.diagnostic.dtcCodes?.length?liveMetrics.diagnostic.dtcCodes.slice(0,3).map((fault,i)=><button type="button" key={i} onClick={()=>setCurrentTab('diagnostics')}><b>{fault.code}</b><span>{fault.descriptionAr}</span></button>):<p>لا توجد رموز أعطال مؤكدة من الجهاز</p>}</div>
                  <button className="zf-pixel-action" type="button" onClick={()=>setCurrentTab('diagnostics')}>⚒ تفاصيل الأخطاء والصيانة</button>
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-alerts">
                  <header><span>أحدث التنبيهات</span><b className="zf-pixel-warn">♟</b></header>
                  <button type="button" onClick={()=>setCurrentTab('alerts')}>{unreadAlertsCount?unreadAlertsCount+' تنبيهات للمركبة المحددة':'لا توجد تنبيهات حالياً'} <span>‹</span></button>
                  <button type="button" onClick={()=>setCurrentTab('alerts')}>عرض سجل التنبيهات <span>‹</span></button>
                </section><section style={{gridArea:"auto",minWidth:0,background:"#151e2d",border:"1px solid #29364a",borderRadius:10}} className="zf-pixel-panel zf-pixel-car">
                  <header><span>{vehicleName}</span><b className={selectedDevice?.connected?'zf-pixel-live':'zf-pixel-muted'}>{selectedDevice?.connected?'متصلة':'غير متصلة'}</b></header>
                  <div className="zf-pixel-car-graphic"><Car size={110} strokeWidth={1.15}/></div>
                  <div className="zf-pixel-car-facts"><span>رقم الجهاز<strong>{selectedDevice?.imei||'—'}</strong></span><span>حالة GPS<strong>{liveMetrics?.gnss.isFixValid?'متاح':'غير متاح'}</strong></span><span>السرعة<strong>{gaugeSpeed===null?'—':Math.round(gaugeSpeed)+' كم/س'}</strong></span></div>
                </section></div>
</div>
<section dir="rtl" className="mt-4 rounded-xl border border-slate-700 bg-[#101827] p-4 text-slate-100">
<div className="flex flex-wrap items-center justify-between gap-3 mb-4"><div><h2 className="text-lg font-bold">جدول المركبات المباشر</h2><p className="text-xs text-slate-400">اختر مركبة لتحديث الخريطة والعدادات أعلاه</p></div><button type="button" onClick={fetchDevices} className="rounded-lg bg-blue-700 px-3 py-2 text-sm">تحديث</button></div>
<div className="grid gap-4 xl:grid-cols-[2fr_1fr]"><div className="overflow-x-auto"><table className="w-full text-sm text-right"><thead className="bg-slate-800 text-slate-300"><tr>{['المركبة','IMEI','الاتصال','آخر ظهور','التتبع'].map(h=><th key={h} className="p-3 whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{devices.map(d=><tr key={d.imei} className={'border-b border-slate-700 '+(selectedImei===d.imei?'bg-blue-950':'')}><td className="p-3"><button type="button" onClick={()=>setSelectedImei(d.imei)} className="text-cyan-300 font-bold">{customNames[d.imei]||d.name||d.imei}</button></td><td className="p-3 font-mono">{d.imei}</td><td className={'p-3 '+(d.connected?'text-emerald-400':'text-slate-400')}>{d.connected?'● متصلة':'○ غير متصلة'}</td><td className="p-3 whitespace-nowrap">{d.lastSeen?new Date(d.lastSeen).toLocaleString('ar-LY'):'—'}</td><td className="p-3"><button type="button" className="rounded bg-blue-700 px-2 py-1" onClick={()=>{setSelectedImei(d.imei);setCurrentTab('map')}}>الخريطة</button></td></tr>)}</tbody></table>{!devices.length&&<p className="p-4 text-slate-400">لا توجد مركبات متاحة</p>}</div><aside className="rounded-lg border border-slate-700 bg-slate-900 p-4"><h3 className="font-bold mb-4">حالة الاتصال بالأسطول</h3>{[['متصلة',devices.filter(d=>d.connected).length,'bg-emerald-500'],['غير متصلة',devices.filter(d=>!d.connected).length,'bg-slate-500']].map(([label,count,color])=><div key={label} className="mb-4"><div className="flex justify-between text-sm"><span>{label}</span><b>{count}</b></div><div className="mt-2 h-2 rounded bg-slate-700"><div className={'h-2 rounded '+color} style={{width:devices.length?Number(count)/devices.length*100+'%':'0%'}}/></div></div>)}<button type="button" onClick={()=>setCurrentTab('alerts')} className="text-cyan-300 text-sm">عرض التنبيهات ←</button></aside></div></section>
            {role==='company_admin'&&selectedImei&&<><VehicleTrackingReport key={selectedImei} imei={selectedImei}/><SmartFleet key={'details-'+selectedImei} imei={selectedImei} reportsOnly={true}/></>}
            </>}
            </div></>}
        {/* Multi-vehicle Switcher Bar (only when > 1 vehicle exists) */}
        {devices.length > 1 && selectedDevice && (
          <div className="bg-white rounded-2xl border border-slate-200 p-3 mb-4 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Car className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  {isAr ? 'المركبة المحددة:' : 'Selected Vehicle:'}
                </span>
                <div className="relative">
                  <select
                    value={selectedImei || ''}
                    onChange={(e) => setSelectedImei(e.target.value)}
                    className="font-bold text-xs text-slate-900 bg-transparent pr-6 pl-2 py-1 border border-slate-200 rounded-lg cursor-pointer focus:outline-hidden"
                  >
                    {devices.map((d) => (
                      <option key={d.imei} value={d.imei}>
                        {customNames[d.imei] || d.name || `IMEI ${d.imei.slice(-6)}`} {d.connected ? '(Live)' : '(Offline)'}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowManageModal(true)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              title={isAr ? 'إدارة المركبة' : 'Manage Vehicle'}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* View 2: Trip History Log matching Screen 3 & 4 in Mockup */}
        {currentTab === 'trips' && (
          <>
            {selectedDevice ? (
              <TripsList device={selectedDevice} lang={lang} />
            ) : (
              <WaitingForVehicleCard isAr={isAr} onRefresh={fetchDevices} device={selectedDevice || devices[0] || null} lastDataAt={telemetry?.receivedAt || null} />
            )}
          </>
        )}

        {/* View 3: Live Vehicle Map matching Screen 2 in Mockup */}
        {currentTab === 'map' && (
          <>
            {selectedDevice ? (
              <>
                <TodayGpsRoute imei={selectedDevice.imei} lang={lang} />
                <TripMap
                  device={selectedDevice}
                  latestTelemetry={telemetry}
                  lang={lang}
                />
              </>
            ) : (
              <WaitingForVehicleCard isAr={isAr} onRefresh={fetchDevices} device={selectedDevice || devices[0] || null} lastDataAt={telemetry?.receivedAt || null} />
            )}
          </>
        )}

        {/* View 4: Vehicle Health & CAN Bus dynamics matching Screen 5 in Mockup */}
        {currentTab === 'vehicle' && (
          <>
            {selectedDevice ? (
              <VehicleDataView
                device={selectedDevice}
                telemetry={telemetry}
                isLoading={isLoadingTelemetry}
                onRefresh={() => selectedImei && fetchTelemetry(selectedImei)}
                lang={lang}
              />
            ) : (
              <WaitingForVehicleCard isAr={isAr} onRefresh={fetchDevices} device={selectedDevice || devices[0] || null} lastDataAt={telemetry?.receivedAt || null} />
            )}
          </>
        )}

        {/* View 5: Vehicle Alerts & Warnings matching Screen 7 in Mockup */}
        {currentTab === 'alerts' && (
          <>
            <NotificationDemo/>
            <section dir="rtl" className="zf-fault-center"><header className="zf-users-hero zf-fault-hero"><div><h2><AlertTriangle size={25}/> إشعارات أعطال الأسطول ({fleetFaults.length})</h2><p>سجلات الأعطال المتاحة، تشمل التاريخية وليست بالضرورة نشطة الآن. تحديث كل 10 ثوانٍ.</p></div></header><div className="zf-fault-filters">{[['all','الكل'],['critical','حرج'],['warning','تحذير'],['other','معلومات']].map(([id,label])=><button type="button" key={id} className={'zf-fault-filter '+id+(faultFilter===id?' selected':'')} onClick={()=>setFaultFilter(id)}>{label} ({fleetFaults.filter(f=>id==='all'||(id==='other'?!['critical','warning'].includes(f.severity||''):f.severity===id)).length})</button>)}</div><label className="zf-fault-search"><Search size={18}/><input type="search" placeholder="بحث بالمركبة أو رمز العطل" value={faultSearch} onChange={e=>setFaultSearch(e.target.value)}/></label>{!fleetFaults.length&&<p>لا توجد سجلات أعطال مستلمة حالياً</p>}{fleetFaults.slice().sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical')).filter(f=>(faultFilter==='all'||(faultFilter==='other'?!['critical','warning'].includes(f.severity||''):f.severity===faultFilter))&&[devices.find(d=>d.imei===f.imei)?.name,f.imei,f.code,f.description].join(' ').toLowerCase().includes(faultSearch.trim().toLowerCase())).map(f=>{const tone=f.severity==='critical'?'critical':f.severity==='warning'?'warning':'other';return <button key={f.imei+':'+f.id} className={'zf-fault-card '+tone} onClick={()=>{setSelectedImei(f.imei);setShowCompanyVehicle(true);setCurrentTab('dashboard')}}><div className="zf-fault-content"><strong>{devices.find(d=>d.imei===f.imei)?.name||f.imei} — {f.code||'عطل'}</strong><p>{f.description}</p><small>سجل في: {f.observed_at?new Date(f.observed_at).toLocaleString('ar-LY'):'—'}</small></div><div className="zf-fault-symbol">{f.code==='P0217'?<Thermometer size={26}/>:f.code==='P0087'?<Fuel size={26}/>:<AlertTriangle size={26}/>}<span>{tone==='critical'?'حرج':tone==='warning'?'تحذير':'معلومات'}</span></div></button>})}</section>
            {selectedDevice ? (
              <AlertsView
                device={selectedDevice}
                telemetry={telemetry}
                lang={lang}
              />
            ) : (
              <WaitingForVehicleCard isAr={isAr} onRefresh={fetchDevices} device={selectedDevice || devices[0] || null} lastDataAt={telemetry?.receivedAt || null} />
            )}
          </>
        )}

        {/* View 6: Detailed CAN Sensors Diagnostic Table matching Screen 6 in Mockup */}
        {currentTab === 'sensors' && (
          <><NotificationDemo/><CanSensorsLog telemetry={telemetry} lang={lang} /></>
        )}

        {/* View 7: FMB140 Packet & CAN/OBD Diagnostics & Log Downloader */}
        {(currentTab === 'smart-fleet'||currentTab==='fleet-reports') && (selectedImei ? <SmartFleet key={selectedImei+currentTab} imei={selectedImei} reportsOnly={currentTab==='fleet-reports'}/> : <section dir="rtl" className="rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100"><h2 className="text-xl font-bold text-cyan-300">{currentTab==='fleet-reports'?'مركز التقارير':'مركز الصيانة والتشخيص'}</h2><p className="my-3">{devices.length ? 'اختر مركبة من القائمة أعلاه لعرض سجلها.' : 'لا توجد مركبات متاحة لهذا الحساب حالياً. تظهر المركبات المسجلة حتى إذا كانت غير متصلة.'}</p><div className="grid grid-cols-2 gap-3">{['خطط الصيانة','أوامر الإصلاح','الأعطال الفنية','تكاليف الصيانة'].map(t=><div key={t} className="rounded-xl border border-slate-700 bg-slate-800 p-4"><p>{t}</p><strong className="text-2xl text-slate-400">—</strong></div>)}</div><button type="button" onClick={fetchDevices} className="mt-4 rounded-xl bg-cyan-700 px-4 py-3">تحديث قائمة المركبات</button></section>)}
        {currentTab === 'diagnostics' && (
          <><section dir="rtl" className="zf-diagnostic-blue-summary rounded-3xl p-5 mb-4"><p className="text-xs zf-diagnostic-accent">ZAINFLEET AI / DIAGNOSTICS</p><h2 className="text-2xl font-bold">مركز التشخيص الفني</h2><p className="text-sm zf-diagnostic-muted">{selectedDevice?vehicleName:'اختر مركبة'} — آخر القراءات المتاحة، وليست تأكيداً لسلامة المركبة</p><div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">{[['حرارة المحرك',liveMetrics?.engine.coolantTempC,'°C'],['دورات المحرك',gaugeRpm,'RPM'],['مستوى الوقود',gaugeFuel,'%'],['السرعة',gaugeSpeed,'km/h']].map(([label,value,unit])=><div key={label} className="zf-diagnostic-blue-metric rounded-2xl p-4"><p className="text-xs zf-diagnostic-muted">{label}</p><strong className="text-2xl zf-diagnostic-accent">{selectedImei&&telemetry?.imei===selectedImei&&value!=null?value:'—'}</strong><small className="block zf-diagnostic-muted">{unit}</small></div>)}</div><p className="text-xs mt-3 zf-diagnostic-muted">{telemetry?.imei===selectedImei&&telemetry?.receivedAt?'آخر استقبال: '+new Date(telemetry.receivedAt).toLocaleString('ar-LY'):'لا توجد قراءة متاحة'}</p><button type="button" onClick={()=>setCurrentTab('smart-fleet')} className="zf-diagnostic-action mt-4 rounded-xl px-4 py-3">سجل الأعطال وأوامر الإصلاح</button></section><DiagnosticView device={selectedDevice} lang={lang} /></>
        )}

        {currentTab === 'profile' && <AccountProfile onPasswordChanged={onLogout} />}

        {/* View 8: Privacy Policy */}
        {currentTab === 'privacy' && <PrivacyPolicy />}
        {currentTab === 'access-control' && (role==='company_admin'?<UsersManagement/>:<AccessControl role={role}/>)}
          </div>
        </div>
      </main>

      {profileOpen && <div className="zf-profile-backdrop" role="presentation" onClick={()=>setProfileOpen(false)}><div className="zf-profile-dialog" role="dialog" aria-modal="true" aria-label="الملف الشخصي" onClick={e=>e.stopPropagation()}><button type="button" className="zf-profile-close" onClick={()=>setProfileOpen(false)}>✕ إغلاق</button><AccountProfile onPasswordChanged={onLogout}/></div></div>}

      {/* Fixed Bottom Navigation for Mobile matching all Mockup screens */}
      <BottomNav
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        unreadAlertsCount={unreadAlertsCount}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        lang={lang}
      />

      {/* Safe Device Management Modal */}
      {showManageModal && selectedDevice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {isAr ? 'إدارة المركبة وبيانات التتبع' : 'Vehicle Settings'}
            </h3>

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">IMEI:</span>
                <span className="font-mono font-bold text-slate-900">{selectedDevice.imei}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isAr ? 'الاسم المعين:' : 'Assigned Name:'}</span>
                <span className="font-bold text-slate-900">{vehicleName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isAr ? 'الحالة:' : 'Connection:'}</span>
                <span className="font-bold text-slate-900">
                  {deviceStatusLabel}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                onClick={() => handleDeleteDevice(selectedDevice.imei)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isAr ? 'مسح بيانات هذه السيارة' : 'Clear vehicle data'}</span>
              </button>

              <button
                onClick={() => setShowManageModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer (Desktop only) */}
      <footer className="border-t border-slate-200 bg-white py-4 mt-auto hidden lg:block">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between text-xs text-slate-500">
          <div>
            &copy; 2026 <span className="font-semibold text-slate-700">ZainFleet CAN</span> &bull;{' '}
            {isAr
              ? 'نظام تتبع المركبات وقراءات كمبيوتر السيارة CAN Bus المباشرة عبر Teltonika FMB140'
              : 'Teltonika FMB140 Live CAN Bus & Vehicle Telemetry'}
          </div>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 font-mono">
              <Radio className="w-3.5 h-3.5 text-blue-600" />
              <span>TCP Port: 5000</span>
            </span>
            <span>&bull;</span>
            <button
              onClick={() => setCurrentTab('privacy')}
              className="text-blue-600 hover:underline"
            >
              {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

const AccountProfile: React.FC<{onPasswordChanged:()=>void}> = ({onPasswordChanged}) => {
  const [profile,setProfile]=useState<{username:string;displayName:string;role:string;companyName?:string|null;email?:string;phone?:string}|null>(null);
  const [current,setCurrent]=useState('');
  const [next,setNext]=useState('');
  const [confirm,setConfirm]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;fetch('/api/auth/profile',{credentials:'same-origin'}).then(r=>{if(!r.ok)throw Error('تعذر تحميل الملف الشخصي');return r.json()}).then(d=>{if(active)setProfile(d)}).catch(()=>{if(active)setMessage('تعذر تحميل بيانات الحساب')});return()=>{active=false}},[]);
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setMessage('');
    if(next.length<10){setMessage('كلمة المرور يجب أن تحتوي على 10 أحرف على الأقل');return;}
    if(next!==confirm){setMessage('تأكيد كلمة المرور غير مطابق');return;}
    setBusy(true);
    try{
      const r=await fetch('/api/auth/change-password',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword:current,newPassword:next})});
      const d=await r.json();
      if(!r.ok){setMessage(d.error||'فشل تغيير كلمة المرور');return;}
      setCurrent('');setNext('');setConfirm('');setMessage('تم الحفظ. يرجى تسجيل الدخول مجدداً.');
      onPasswordChanged();
    }catch{setMessage('تعذر الاتصال بالخادم');}finally{setBusy(false);}
  };
  return <section className="zf-account-profile" dir="rtl">
    <div className="zf-profile-heading"><div className="zf-profile-avatar"><Users size={30}/></div><div><h2>الملف الشخصي</h2><p>بيانات الحساب وأمان تسجيل الدخول</p></div></div>
    <div className="zf-profile-details">
      <div><small>الاسم</small><strong>{profile?.displayName||'جارٍ التحميل...'}</strong></div>
      <div><small>اسم المستخدم</small><strong dir="auto">{profile?.username||'—'}</strong></div>
      <div><small>الصلاحية</small><strong>{profile?.role==='admin'?'مدير النظام':profile?.role==='company_admin'?'مدير شركة':profile?.role==='employee'?'موظف':'مستخدم'}</strong></div>
      {profile?.companyName&&<div><small>الشركة</small><strong>{profile.companyName}</strong></div>}
      {profile?.email&&<div><small>البريد الإلكتروني</small><strong dir="auto">{profile.email}</strong></div>}
      {profile?.phone&&<div><small>الهاتف</small><strong dir="auto">{profile.phone}</strong></div>}
    </div>
    <form className="zf-profile-form" onSubmit={submit}>
      <h3><LockKeyhole size={19}/> تغيير كلمة المرور</h3>
      <label>كلمة المرور الحالية<input type="password" autoComplete="current-password" required value={current} onChange={e=>setCurrent(e.target.value)}/></label>
      <label>كلمة المرور الجديدة<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={next} onChange={e=>setNext(e.target.value)}/></label>
      <label>تأكيد كلمة المرور<input type="password" autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
      {message&&<p role="status" className="zf-profile-message">{message}</p>}
      <button type="submit" disabled={busy}>{busy?'جارٍ الحفظ...':'حفظ كلمة المرور'}</button>
    </form>
  </section>;
};

interface WaitingProps {
  isAr: boolean;
  onRefresh: () => void;
  device: DeviceInfo | null;
  lastDataAt: string | null;
}

const WaitingForVehicleCard: React.FC<WaitingProps> = ({ isAr, onRefresh, device, lastDataAt }) => {
  const [secondsWaiting, setSecondsWaiting] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsWaiting(s => s + 1);
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const [networkStatus, setNetworkStatus] = useState<{tcpConnectionsSinceStart:number;lastTcpConnectionAt:string|null;lastAvlPacketAt:string|null;tcpPublicHost:string|null;tcpPublicPort:number|null}|null>(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/health', { cache: 'no-store' });
        if (response.ok && active) {
          const json = await response.json();
          setNetworkStatus({
            tcpConnectionsSinceStart: Number(json.tcpConnectionsSinceStart ?? 0),
            lastTcpConnectionAt: json.lastTcpConnectionAt ?? null,
            lastAvlPacketAt: json.lastAvlPacketAt ?? null,
            tcpPublicHost: json.tcpPublicHost ?? null,
            tcpPublicPort: json.tcpPublicPort ?? null
          });
        }
      } catch { /* retain the last known status */ }
    };
    load();
    const timer = window.setInterval(load, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const [connectionDiagnosis, setConnectionDiagnosis] = useState<{reasonCode:string;reasonAr:string;lastTcpFailure:{code:string;message:string;at:string}|null}|null>(null);
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/connection/diagnostics', { cache: 'no-store' });
        if (response.ok && active) setConnectionDiagnosis(await response.json());
      } catch { /* Network errors are shown by the existing /health state. */ }
    };
    check();
    const timer = window.setInterval(check, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const latestReceivedAt = lastDataAt || device?.lastPacketAt || null;
  const latestMs = latestReceivedAt ? Date.parse(latestReceivedAt) : NaN;
  const ageSeconds = Number.isFinite(latestMs) ? Math.max(0, Math.floor((nowMs - latestMs) / 1000)) : null;
  const duration = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return [h, m, sec].map(x => String(x).padStart(2, '0')).join(':');
  };
  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center max-w-3xl mx-auto shadow-xs my-6">
      <div className="w-20 h-20 rounded-3xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center mb-6 shadow-2xs">
        <Car className="w-10 h-10 animate-bounce" />
      </div>

      <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
        {isAr
          ? 'في انتظار اتصال سيارتك وجهاز Teltonika FMB140...'
          : 'Waiting for Teltonika FMB140 Vehicle Connection...'}
      </h2>

      <p className="text-sm text-slate-600 mt-2 max-w-xl mx-auto leading-relaxed">
        {isAr
          ? 'السيرفر يستمع لاتصالات TCP. لا تظهر البيانات إلا بعد وصول الجهاز فعلياً وإرسال حزم AVL؛ وتظهر قراءات CAN فقط إذا كان الجهاز موصولاً ومضبوطاً لإرسالها.'
          : 'The server is listening for real-time TCP connections and CAN bus packets (M-CAN & C-CAN). Turn on the vehicle ignition to begin streaming telemetry.'}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3 text-center">
        <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4">
          <div className="text-xs font-semibold text-slate-500">{isAr ? 'مدة انتظار هذه الشاشة' : 'Waiting on this screen'}</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-blue-700" dir="ltr">{duration(secondsWaiting)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="text-xs font-semibold text-slate-500">{isAr ? 'آخر إرسال مسجّل' : 'Last known transmission'}</div>
          <div className="mt-2 font-mono text-lg font-bold text-slate-900" dir="ltr">{ageSeconds === null ? '—' : duration(ageSeconds)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{ageSeconds === null ? (isAr ? 'لا توجد بيانات محفوظة' : 'No saved timestamps') : (isAr ? 'الوقت المنقضي منذ آخر إشارة' : 'Elapsed since last signal')}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-500">{isAr ? 'حالة الجهاز' : 'Device state'}</div>
          <div className={`mt-2 text-base font-bold ${device?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
            {device?.connected ? (isAr ? 'متصل بالخادم' : 'TCP connected') : device ? (isAr ? 'غير متصل الآن' : 'Currently offline') : (isAr ? 'لم يسجل اتصال بعد' : 'Not detected yet')}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">{device?.totalRecords ? `${device.totalRecords} ${isAr ? 'سجل AVL مستلم' : 'AVL records received'}` : (isAr ? 'بانتظار بيانات AVL' : 'Awaiting AVL data')}</div>
        </div>
      </div>
      <p className="mt-4 text-xs leading-6 text-slate-500">
        {isAr ? 'يتم فحص الاتصال تلقائياً كل 4 ثوانٍ. العداد يقيس الانتظار، ولا يحدد موعد تشغيل الجهاز؛ يتوقف الإرسال على إعدادات الجهاز والشبكة.' : 'Connection is checked every 4 seconds. This timer shows elapsed waiting, not an exact time until the tracker reconnects.'}
      </p>
      <div className={`mt-5 rounded-2xl border p-4 text-start ${connectionDiagnosis?.reasonCode === 'DATA_RECEIVED' ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
        <div className="mb-2 flex items-center gap-2 font-extrabold text-slate-900">
          <span>{isAr ? 'نتيجة تشخيص الاتصال' : 'Connection diagnosis'}</span>
          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-mono" dir="ltr">{connectionDiagnosis?.reasonCode || 'CHECKING'}</span>
        </div>
        <p className="text-sm leading-7 text-slate-800">{connectionDiagnosis
          ? (isAr ? connectionDiagnosis.reasonAr : connectionDiagnosis.reasonCode.replaceAll('_', ' '))
          : (isAr ? 'جاري فحص السيرفر...' : 'Checking connection...')}</p>
        {connectionDiagnosis?.lastTcpFailure && (
          <p className="mt-2 text-xs text-slate-600">
            {isAr ? 'آخر خطأ مسجل:' : 'Last observed error:'} {connectionDiagnosis.lastTcpFailure.code} — {connectionDiagnosis.lastTcpFailure.message}
          </p>
        )}
        <p className="mt-2 text-xs text-slate-500">{isAr
          ? 'التشخيص يعتمد على ما رآه السيرفر فقط. لا يستطيع كشف أعطال الشريحة أو الشبكة قبل وصول اتصال TCP.'
          : 'Diagnosis is limited to events observed by the server; a device-side cause cannot be proven without incoming traffic.'}</p>
      </div>
      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-start text-xs leading-7">
        <div className="mb-2 font-bold text-slate-800">{isAr ? 'تشخيص الاتصال من السيرفر' : 'Server-side connection diagnostics'}</div>
        <div>{isAr ? 'اتصالات TCP منذ تشغيل السيرفر:' : 'Inbound TCP connections since startup:'} <strong>{networkStatus?.tcpConnectionsSinceStart ?? '—'}</strong></div>
        <div>{isAr ? 'آخر اتصال TCP:' : 'Last inbound TCP:'} <strong dir="ltr">{networkStatus?.lastTcpConnectionAt ? new Date(networkStatus.lastTcpConnectionAt).toLocaleString() : '—'}</strong></div>
        <div>{isAr ? 'آخر حزمة AVL مفكوكة:' : 'Last decoded AVL packet:'} <strong dir="ltr">{networkStatus?.lastAvlPacketAt ? new Date(networkStatus.lastAvlPacketAt).toLocaleString() : '—'}</strong></div>
        <p className="mt-2 text-slate-500">{networkStatus && networkStatus.tcpConnectionsSinceStart === 0
          ? (isAr ? 'لم يصل أي اتصال TCP لهذه النسخة من السيرفر. تأكد من عنوان ومنفذ Railway TCP Proxy الخارجي.' : 'No TCP traffic has reached this server process. Check the external Railway TCP proxy address and port.')
          : networkStatus?.lastAvlPacketAt
          ? (isAr ? 'وصلت بيانات AVL إلى السيرفر. إذا لم تظهر في اللوحة فتحقق من الجهاز المحدد وسجل البيانات.' : 'AVL data has reached the server. Check selected device and history if the dashboard remains empty.')
          : (isAr ? 'وصل اتصال TCP لكن لم تُفك حزمة AVL حتى الآن. راجع سجل المصافحة وفك الحزم.' : 'TCP traffic arrived but no AVL packet has been decoded yet. Inspect handshake and parsing logs.')}</p>
      </div>
            {/* Connection Info Box */}
      <div className="mt-8 p-5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-700 text-left max-w-lg mx-auto">
        <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-2">
          <Server className="w-4 h-4 text-blue-600" />
          <span>{isAr ? 'بيانات اتصال جهاز الـ FMB140 في برنامج Configurator:' : 'Teltonika Configurator Settings:'}</span>
        </h3>

        <p className="mb-3 text-amber-700">{isAr ? "لا تستخدم القيم القديمة؛ يجب مطابقة العنوان والمنفذ الخارجيين من إعدادات Railway TCP Proxy." : "Always match the external endpoint shown in Railway TCP Proxy settings. The internal port 5000 is not the public port."}</p>
        <div className="space-y-1.5 font-mono text-[11px]">
          <div className="flex justify-between py-1 border-b border-slate-200/60">
            <span className="text-slate-500">Server Domain / IP:</span>
            <span className="font-bold text-slate-900">{networkStatus?.tcpPublicHost || (isAr ? "غير مضبوط — راجع Railway" : "Not configured — check Railway")}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-200/60">
            <span className="text-slate-500">Server Port:</span>
            <span className="font-bold text-blue-600">{networkStatus?.tcpPublicPort ? `${networkStatus.tcpPublicPort} (TCP)` : (isAr ? "غير مضبوط" : "Not configured")}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-slate-200/60">
            <span className="text-slate-500">Data Protocol:</span>
            <span className="font-bold text-slate-900">Codec 8 / Codec 8 Extended</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-500">CAN Bus Wiring:</span>
            <span className="font-bold text-emerald-700">CAN1 (M-CAN) + CAN2 (C-CAN)</span>
          </div>
        </div>
      </div>

      <div className="mt-8 flex justify-center">
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors"
        >
          <RotateCw className="w-4 h-4" />
          <span>{isAr ? 'فحص الاتصال وتحديث' : 'Check for Connection'}</span>
        </button>
      </div>
    </div>
  );
};


// Login gate is mounted before the dashboard, so vehicle API polling starts only after authentication.
export const App: React.FC = () => {
  const [auth, setAuth] = useState<'checking' | 'guest' | 'logged-in'>('checking');
  const [account, setAccount] = useState<{role:'admin'|'company_admin'|'employee'|'user';displayName:string}>({role:'admin',displayName:'محمد زين'});
  const [username, setUsername] = useState('Admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(async response => response.ok ? response.json() : {authenticated: false})
      .then(data => { if (active) {setAuth(data.authenticated ? 'logged-in' : 'guest'); if (data.authenticated) setAccount({role:data.role === 'company_admin' ? 'company_admin' : data.role === 'employee' ? 'employee' : data.role === 'user' ? 'user':'admin',displayName:data.displayName||'محمد زين'}); } })
      .catch(() => { if (active) {setAuth('guest');setError('تعذر الاتصال بالخادم. تحقق من تشغيل Railway.');} });
    return () => { active = false; };
  }, []);
  const login = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok) { setError(data.error || 'تعذر تسجيل الدخول'); return; }
      setAccount({role:data.role === 'company_admin'?'company_admin':data.role === 'employee'?'employee':data.role === 'user'?'user':'admin',displayName:data.displayName||'محمد زين'});setAuth('logged-in'); setPassword('');
    } catch { setError('تعذر الاتصال بالخادم. حاول مرة أخرى.'); }
    finally { setBusy(false); }
  };
  const logout = async () => {
    try { await fetch('/api/auth/logout', {method: 'POST', credentials: 'same-origin'}); }
    finally { setAuth('guest'); setPassword(''); }
  };
  if (auth === 'checking') return <div className="zf-auth-loading zf-daylight-loading" dir="rtl"><ShieldCheck size={35} /> جاري التحقق من الجلسة...</div>;
  if (auth === 'logged-in') return <DashboardApp onLogout={logout} role={account.role} displayName={account.displayName} />;
  return (
    <main className="zf-daylight-login" dir="rtl">
      <div className="zf-login-new-shell">
        <section className="zf-login-new-showcase" aria-label="تعريف بالمنظومة">
          <div className="zf-login-new-brand" dir="ltr"><span><Route size={32}/></span><strong>ZainFleet <em>AI</em></strong></div>
          <div className="zf-login-new-intro"><span className="zf-login-new-eyebrow">SMART FLEET MANAGEMENT</span><h2>أسطولك أمامك.<br/><em>إدارة أذكى، ورؤية أوضح.</em></h2><p>منصة موحدة لتتبع المركبات وإدارة العمليات والصيانة والسلامة التشغيلية.</p></div>
          <div className="zf-login-new-illustration" aria-hidden="true">
            <div className="zf-login-new-preview-head"><span><MapPin size={18}/> مراقبة الأسطول</span><small>معاينة توضيحية</small></div>
            <svg viewBox="0 0 600 290" role="presentation" className="zf-login-new-map">
              <rect width="600" height="290" fill="#e5edf4"/>
              <path d="M0 0H600V60L527 77 435 44 359 87 263 65 167 102 80 64 0 92Z" fill="#9dd8fa"/>
              <path d="M40 128 133 111 196 167 137 230 65 207ZM410 132 506 114 558 190 478 239 415 197Z" fill="#d3e9d9"/>
              {Array.from({length:10},(_,i)=><path key={'v'+i} d={'M'+(i*67-70)+' 56L'+(i*67+85)+' 290'} stroke="#fff" strokeWidth="7" fill="none"/>)}
              {Array.from({length:7},(_,i)=><path key={'h'+i} d={'M0 '+(i*45+80)+'L600 '+(i*45+14)} stroke="#fff" strokeWidth="5" fill="none"/>)}
              <path d="M-15 232Q150 198 233 152T410 133 615 82M95 290Q179 185 273 155T475 48" stroke="#f9faff" strokeWidth="14" fill="none"/>
              <path d="M-15 232Q150 198 233 152T410 133 615 82" stroke="#6eadee" strokeWidth="4" fill="none"/>
              <path d="M115 209Q202 185 273 155T420 128" stroke="#0879e5" strokeWidth="4" strokeDasharray="8 5" fill="none"/>
              {[[115,209,'#0d9950'],[273,155,'#0879e5'],[420,128,'#e2a018']].map(([x,y,c],i)=><g key={i} transform={'translate('+x+' '+y+')'}><circle r="20" fill={String(c)} opacity=".16"/><rect x="-13" y="-13" width="26" height="26" rx="9" fill={String(c)} stroke="white" strokeWidth="2"/><path d="M-7 0-4-5H4L7 0V5H-7ZM-5 5V8M5 5V8" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round"/></g>)}
            </svg>
            <div className="zf-login-new-preview-foot"><span><Radio size={15}/> التتبع</span><span><Gauge size={15}/> الأداء</span><span><ShieldCheck size={15}/> السلامة</span></div>
          </div>
          <div className="zf-login-new-benefits"><span><MapPin size={20}/> متابعة المركبات</span><span><Activity size={20}/> مؤشرات التشغيل</span><span><ShieldCheck size={20}/> إدارة الصلاحيات</span></div>
        </section>
        <section className="zf-login-new-card">
          <div className="zf-login-new-card-top"><span><ShieldCheck size={26}/></span><small>بوابة الدخول للمنظومة</small></div>
          <h1>مرحباً بعودتك</h1>
          <p className="zf-login-new-subtitle">سجّل الدخول للوصول إلى لوحة التحكم الخاصة بك.</p>
          <form onSubmit={login} className="zf-zain-form">
            <label className="zf-login-new-label" htmlFor="zf-user">البريد الإلكتروني أو اسم المستخدم</label><div className="zf-zain-field"><input aria-label="البريد الإلكتروني أو اسم المستخدم" id="zf-user" autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} required placeholder="أدخل اسم المستخدم أو البريد الإلكتروني" /><span><Users size={21}/></span></div>
            <label className="zf-login-new-label" htmlFor="zf-password">كلمة المرور</label><div className="zf-zain-field"><input aria-label="كلمة المرور" id="zf-password" type={showPassword?'text':'password'} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="كلمة المرور" /><button type="button" aria-label={showPassword?'إخفاء كلمة المرور':'إظهار كلمة المرور'} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff size={24}/>:<Eye size={24}/>}</button><span><LockKeyhole size={23}/></span></div>
            <div className="zf-zain-options"><span>نسيت كلمة المرور؟ تواصل مع مدير النظام.</span></div>
            {error && <p role="alert" className="zf-mobile-login-error">{error}</p>}
            <button type="submit" className="zf-zain-submit" disabled={busy}><LogIn size={23}/>{busy?'جارٍ تسجيل الدخول...':'تسجيل الدخول'}</button>
          </form>
          <div className="zf-login-new-security"><LockKeyhole size={15}/> الدخول حسب الصلاحيات المخصصة لحسابك</div>
        </section>
      </div>
    </main>
  );};
export default App;

