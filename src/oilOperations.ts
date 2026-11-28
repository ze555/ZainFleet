import type {Express,Request,Response} from 'express';
import {randomUUID} from 'node:crypto';
import {pool} from './db/postgres.js';
type Actor={user:string;companyId:string|null};
type Deps={manager:(req:Request)=>Actor|null;access:(req:Request,imei:string)=>boolean;devices:(req:Request)=>{imei:string}[]};
const kinds=['fences','journeys','incidents','costs','sos-config'] as const;
const str=(v:unknown,n=200)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const num=(v:any,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
let ready:Promise<unknown>|null=null;
export function ensureOilOperationsTables(){if(!pool)throw Error('DB unavailable');return ready??=pool.query(`
CREATE TABLE IF NOT EXISTS fleet_oil_records(id uuid PRIMARY KEY,company_id text NOT NULL,kind text NOT NULL,data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS fleet_oil_records_company_kind ON fleet_oil_records(company_id,kind,updated_at DESC);
CREATE TABLE IF NOT EXISTS fleet_oil_records_audit(id bigserial PRIMARY KEY,company_id text NOT NULL,record_id uuid NOT NULL,actor text NOT NULL,action text NOT NULL,data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fleet_geofence_state(fence_id uuid NOT NULL,imei text NOT NULL,last_gps timestamptz NOT NULL,inside boolean NOT NULL,speeding boolean NOT NULL,checked_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(fence_id,imei));
CREATE TABLE IF NOT EXISTS fleet_geofence_events(id bigserial PRIMARY KEY,company_id text NOT NULL,fence_id uuid NOT NULL,fence_name text NOT NULL,imei text NOT NULL,event_type text NOT NULL,gps_time timestamptz NOT NULL,observed_at timestamptz NOT NULL DEFAULT now(),speed_kmh integer NOT NULL,UNIQUE(fence_id,imei,event_type,gps_time));
CREATE INDEX IF NOT EXISTS fleet_geofence_events_company_time ON fleet_geofence_events(company_id,gps_time DESC);
CREATE TABLE IF NOT EXISTS fleet_oil_signal_events(id bigserial PRIMARY KEY,company_id text NOT NULL,record_id uuid NOT NULL,imei text NOT NULL,event_type text NOT NULL,gps_time timestamptz NOT NULL,detail jsonb NOT NULL,observed_at timestamptz NOT NULL DEFAULT now(),UNIQUE(record_id,event_type,gps_time));
CREATE INDEX IF NOT EXISTS fleet_oil_signal_events_company_time ON fleet_oil_signal_events(company_id,gps_time DESC);
CREATE TABLE IF NOT EXISTS fleet_oil_signal_state(record_id uuid PRIMARY KEY,last_gps timestamptz NOT NULL DEFAULT '1970-01-01',flag boolean NOT NULL DEFAULT false,checked_at timestamptz NOT NULL DEFAULT now());
`).catch(e=>{ready=null;throw e})}
// Isolated periodic reader of persisted telemetry; never runs in the TCP/ACK path.
let monitoring=false;
let running=false;
function insideZone(z:any,lat:number,lng:number){
 if(z.kind==='rectangle')return lat>=z.south&&lat<=z.north&&lng>=z.west&&lng<=z.east;
 const rad=Math.PI/180,dlat=(lat-z.lat)*rad,dlng=(lng-z.lng)*rad;
 const h=Math.sin(dlat/2)**2+Math.cos(z.lat*rad)*Math.cos(lat*rad)*Math.sin(dlng/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))<=z.radius;
}
async function monitorGeofences(){
 if(running||!pool)return;running=true;
 let client:import('pg').PoolClient|undefined;
 try{
 await ensureOilOperationsTables();client=await pool.connect();await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='5s'");
 const lock=await client.query('SELECT pg_try_advisory_xact_lock(71833012) AS locked');
 if(!lock.rows[0]?.locked){await client.query('ROLLBACK');return}
 // Fairly rotate through at most 100 active fence/vehicle pairs per pass.
 // Demo company is deliberately excluded from automatic operational alerts.
 const pairs=await client.query(`SELECT f.id,f.company_id,f.data,td.imei,s.last_gps,s.inside,s.speeding
 FROM fleet_oil_records f CROSS JOIN fleet_identity_state i
 CROSS JOIN LATERAL jsonb_each_text(i.assignments) AS a(imei,company_id)
 JOIN tracker_devices td ON td.imei=a.imei
 LEFT JOIN fleet_geofence_state s ON s.fence_id=f.id AND s.imei=td.imei
 WHERE f.kind='fences' AND f.data->>'status'='active' AND i.id=1
 AND f.company_id=a.company_id AND f.company_id<>'zf-demo-company-v1'
 AND (f.data->>'all'='true' OR (f.data->'imeis') ? td.imei::text)
 ORDER BY s.checked_at NULLS FIRST,f.id,td.imei LIMIT 100`);
 for(const p of pairs.rows){
 const q=await client.query(`SELECT gps_time,latitude,longitude,speed_kmh FROM tracker_telemetry
 WHERE imei=$1 AND satellites>0 AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
 AND (latitude<>0 OR longitude<>0) AND gps_time<=now() AND gps_time>=now()-interval '15 minutes'
 ORDER BY gps_time DESC,id DESC LIMIT 1`,[p.imei]);
 const v=q.rows[0];if(!v){await client.query("INSERT INTO fleet_geofence_state(fence_id,imei,last_gps,inside,speeding) VALUES($1,$2,'1970-01-01'::timestamptz,false,false) ON CONFLICT(fence_id,imei) DO UPDATE SET checked_at=now()",[p.id,p.imei]);continue}
 const time=new Date(v.gps_time),last=p.last_gps?new Date(p.last_gps).getTime():0;
 const inside=insideZone(p.data.zone,v.latitude,v.longitude),speeding=inside&&v.speed_kmh>p.data.speedLimit;
 if(time.getTime()>last){
 const events:string[]=[];
 if(last&&time.getTime()-last<=15*60000){if(inside!==p.inside)events.push(inside?'enter':'exit');if(speeding&&!p.speeding)events.push('speeding')}
 for(const event of events)await client.query(`INSERT INTO fleet_geofence_events(company_id,fence_id,fence_name,imei,event_type,gps_time,speed_kmh) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,[p.company_id,p.id,p.data.name,p.imei,event,time,v.speed_kmh]);
 await client.query(`INSERT INTO fleet_geofence_state(fence_id,imei,last_gps,inside,speeding) VALUES($1,$2,$3,$4,$5) ON CONFLICT(fence_id,imei) DO UPDATE SET last_gps=EXCLUDED.last_gps,inside=EXCLUDED.inside,speeding=EXCLUDED.speeding,checked_at=now()`,[p.id,p.imei,time,inside,speeding]);
 }else await client.query('UPDATE fleet_geofence_state SET checked_at=now() WHERE fence_id=$1 AND imei=$2',[p.id,p.imei]);
 }
 await client.query('COMMIT');
 }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});console.warn('[Oil monitor] cycle skipped:',e instanceof Error?e.message:'unknown error');}
 finally{client?.release();running=false}
}
function routeDistanceMeters(lat:number,lng:number,route:number[][]){
 const scale=111195,cos=Math.cos(lat*Math.PI/180);
 let best=Infinity;
 for(let i=1;i<route.length;i++){
 const a=route[i-1],b=route[i],ax=(a[1]-lng)*cos*scale,ay=(a[0]-lat)*scale,bx=(b[1]-lng)*cos*scale,by=(b[0]-lat)*scale;
 const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
 best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
 }
 return best;
}
let signalRunning=false;
async function monitorOilSignals(){
 if(signalRunning||!pool)return;signalRunning=true;let c:import('pg').PoolClient|undefined;
 try{
 await ensureOilOperationsTables();c=await pool.connect();await c.query('BEGIN');await c.query("SET LOCAL statement_timeout='5s'");
 if(!(await c.query('SELECT pg_try_advisory_xact_lock(71833013) AS locked')).rows[0]?.locked){await c.query('ROLLBACK');return;}
 const q=await c.query(`SELECT f.id,f.company_id,f.kind,f.data,f.created_at,f.updated_at,s.last_gps,s.flag
 FROM fleet_oil_records f JOIN fleet_identity_state i ON i.id=1
 LEFT JOIN fleet_oil_signal_state s ON s.record_id=f.id
 WHERE f.kind IN ('journeys','sos-config') AND f.data->>'status'='active'
 AND f.company_id<>'zf-demo-company-v1' AND i.assignments->>(f.data->>'imei')=f.company_id
 ORDER BY s.checked_at NULLS FIRST,f.id LIMIT 40`);
 for(const row of q.rows){
 const d=row.data,imei=d.imei,last=row.last_gps?new Date(row.last_gps).getTime():0;
 const base=row.kind==='journeys'?(d.lastActionAt||row.updated_at):row.created_at;
 const p=await c.query(`SELECT gps_time,latitude,longitude,speed_kmh,satellites,record FROM tracker_telemetry WHERE imei=$1 AND gps_time>= $2::timestamptz AND gps_time> $3::timestamptz AND gps_time<=now() AND gps_time>=now()-interval '15 minutes' ORDER BY gps_time ASC,id ASC LIMIT 100`,[imei,base,new Date(last||0)]);
 let flag=!!row.flag,latest=last;
 for(const v of p.rows){
 const time=new Date(v.gps_time),ms=time.getTime();if(ms<=latest)continue;latest=ms;
 let event:string|null=null,detail:any={};
 if(row.kind==='journeys'&&Array.isArray(d.route)&&d.route.length>=2&&v.satellites>0&&Number.isFinite(v.latitude)&&Number.isFinite(v.longitude)&&(v.latitude!==0||v.longitude!==0)){
 const meters=routeDistanceMeters(v.latitude,v.longitude,d.route),outside=meters>d.corridorMeters;
 if(outside&&!flag){event='route_deviation';detail={distanceMeters:Math.round(meters),corridorMeters:d.corridorMeters}}flag=outside;
 }else if(row.kind==='sos-config'){
 // Only an explicitly configured event ID and matching IO value can trigger a report.
 const io=Array.isArray(v.record?.ioElements)?v.record.ioElements.find((x:any)=>x.id===d.ioId):null;
 if(v.record?.eventIoId===d.ioId&&io&&String(io.value)===d.activeValue){event='sos_input';detail={ioId:d.ioId,activeValue:d.activeValue,source:'configured_input'}}
 }
 if(event){
 const inserted=await c.query(`INSERT INTO fleet_oil_signal_events(company_id,record_id,imei,event_type,gps_time,detail) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING RETURNING id`,[row.company_id,row.id,imei,event,time,JSON.stringify(detail)]);
 if(event==='sos_input'&&inserted.rowCount){
 const incident={imei,description:'إشارة استغاثة من المدخل المهيأ — تحقق ميدانياً',priority:'urgent',status:'open',source:'configured_input',gpsTime:time.toISOString(),signalId:String(inserted.rows[0].id)};
 await c.query(`WITH s AS (INSERT INTO fleet_oil_records(id,company_id,kind,data) VALUES($1,$2,'incidents',$3::jsonb) RETURNING *) INSERT INTO fleet_oil_records_audit(company_id,record_id,actor,action,data) SELECT company_id,id,'oil-monitor','sos_input',data FROM s`,[randomUUID(),row.company_id,JSON.stringify(incident)]);
 }
 }
 }
 await c.query(`INSERT INTO fleet_oil_signal_state(record_id,last_gps,flag) VALUES($1,$2,$3) ON CONFLICT(record_id) DO UPDATE SET last_gps=EXCLUDED.last_gps,flag=EXCLUDED.flag,checked_at=now()`,[row.id,new Date(latest||0),flag]);
 }
 await c.query('COMMIT');
 }catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});console.warn('[Oil signals] cycle skipped:',e instanceof Error?e.message:'unknown');}finally{c?.release();signalRunning=false;}
}
export function startOilMonitor(){
 if(monitoring||!pool)return;monitoring=true;
 setInterval(()=>{void monitorGeofences()},30000).unref();
 setInterval(()=>{void monitorOilSignals()},35000).unref();
}
export function attachOilOperations(app:Express,deps:Deps){
 const guard=(req:Request,res:Response)=>{const a=deps.manager(req);if(!a?.companyId){res.sendStatus(403);return null;}return a as {user:string;companyId:string};};
 const kindOk=(k:string)=>kinds.includes(k as typeof kinds[number]);
 const validImei=(req:Request,v:any)=>typeof v==='string'&&deps.access(req,v)&&deps.devices(req).some(d=>d.imei===v);
 app.get('/api/oil-operations/geofence-events',async(req,res)=>{
 const a=guard(req,res);if(!a)return;
 try{await ensureOilOperationsTables();const q=await pool!.query('SELECT id::text,fence_name,imei,event_type,gps_time,observed_at,speed_kmh FROM fleet_geofence_events WHERE company_id=$1 ORDER BY gps_time DESC,id DESC LIMIT 500',[a.companyId]);res.setHeader('Cache-Control','no-store');res.json(q.rows)}catch{res.sendStatus(503)}
 });
 app.get('/api/oil-operations/signal-events',async(req,res)=>{
 const a=guard(req,res);if(!a)return;try{await ensureOilOperationsTables();const q=await pool!.query('SELECT id::text,imei,event_type,gps_time,observed_at,detail FROM fleet_oil_signal_events WHERE company_id=$1 ORDER BY gps_time DESC LIMIT 500',[a.companyId]);res.setHeader('Cache-Control','no-store');res.json(q.rows)}catch{res.sendStatus(503)}
 });
 // Optional AI: send only explicitly approved aggregate counts, never routes, names, IMEIs or coordinates.
 const aiLast=new Map<string,number>();
 app.get('/api/oil-operations/ai-status',(req,res)=>{const a=guard(req,res);if(!a)return;res.setHeader('Cache-Control','no-store');res.json({enabled:!!process.env.OPENAI_API_KEY})});
 app.post('/api/oil-operations/ai-summary',async(req,res)=>{
 const a=guard(req,res);if(!a)return;if(req.body?.consent!==true){res.sendStatus(400);return;}
 if(!process.env.OPENAI_API_KEY){res.status(503).json({error:'AI provider not configured'});return;}
 if(Date.now()-(aiLast.get(a.companyId)||0)<60000){res.sendStatus(429);return;}
 aiLast.set(a.companyId,Date.now());
 try{await ensureOilOperationsTables();const r=await pool!.query(`SELECT
 count(*) FILTER(WHERE kind='fences' AND data->>'status'='active')::int AS active_sites,
 count(*) FILTER(WHERE kind='journeys' AND data->>'status'='active')::int AS active_journeys,
 count(*) FILTER(WHERE kind='journeys' AND data->>'status'='active' AND (data->>'eta')::timestamptz<now())::int AS overdue_journeys,
 count(*) FILTER(WHERE kind='incidents' AND data->>'status'<>'closed')::int AS open_incidents,
 count(*) FILTER(WHERE kind='incidents' AND data->>'status'<>'closed' AND data->>'priority'='urgent')::int AS urgent_incidents
 FROM fleet_oil_records WHERE company_id=$1`,[a.companyId]);
 const counts={...r.rows[0],fleet_size:deps.devices(req).length};
 const upstream=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Authorization':'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),body:JSON.stringify({model:process.env.OIL_AI_MODEL||'gpt-4.1-mini',store:false,max_output_tokens:500,instructions:'اكتب ملخصاً إدارياً عربياً قصيراً من الأعداد المجمعة فقط. لا تخترع بيانات أو تشخيصات أو تقديرات جاهزية أو توفير. اذكر أن الأرقام ليست ضمان سلامة، وقدم أولويات مراجعة بشرية لا قرارات آلية للطوارئ.',input:JSON.stringify(counts)})});
 if(!upstream.ok){res.status(502).json({error:'AI provider unavailable'});return;}
 const response=await upstream.json();const answer=(response.output||[]).flatMap((o:any)=>Array.isArray(o.content)?o.content:[]).filter((v:any)=>v.type==='output_text'&&typeof v.text==='string').map((v:any)=>v.text).join('\n');
 if(!answer){res.sendStatus(502);return;}res.json({answer,counts});
 }catch{res.sendStatus(503)}
 });
 app.get('/api/oil-operations/:kind',async(req,res)=>{
 const a=guard(req,res);if(!a)return;const k=String(req.params.kind);if(!kindOk(k)){res.sendStatus(404);return;}
 try{await ensureOilOperationsTables();const q=await pool!.query('SELECT id,data,created_at,updated_at FROM fleet_oil_records WHERE company_id=$1 AND kind=$2 ORDER BY updated_at DESC LIMIT 500',[a.companyId,k]);res.setHeader('Cache-Control','no-store');res.json(q.rows)}catch{res.sendStatus(503)}
 });
 app.post('/api/oil-operations/:kind',async(req,res)=>{
 const a=guard(req,res);if(!a)return;const k=String(req.params.kind),v=req.body??{};if(!kindOk(k)){res.sendStatus(404);return;}
 let data:any;
 if(k==='fences'){
 const z=v.zone;const rect=z?.kind==='rectangle'&&num(z.south,-85,85)&&num(z.north,-85,85)&&num(z.west,-180,180)&&num(z.east,-180,180)&&z.north-z.south>=.00001&&z.east-z.west>=.00001&&z.east-z.west<=180;
 const circle=z?.kind==='circle'&&num(z.lat,-85,85)&&num(z.lng,-180,180)&&num(z.radius,100,100000);
 if(!str(v.name)||(!rect&&!circle)||!num(v.speedLimit,5,160)||!Array.isArray(v.imeis)||v.imeis.length>5000||!v.imeis.every((id:any)=>validImei(req,id))||typeof v.all!=='boolean'||(!v.all&&!v.imeis.length)){res.sendStatus(400);return;}
 data={name:v.name.trim(),zone:rect?{kind:'rectangle',south:z.south,north:z.north,west:z.west,east:z.east}:{kind:'circle',lat:z.lat,lng:z.lng,radius:z.radius},all:v.all,imeis:[...new Set(v.imeis)],speedLimit:v.speedLimit,status:'active'};
 }else if(k==='journeys'){
 if(!validImei(req,v.imei)||!str(v.origin)||!str(v.destination)||!str(v.driver)||!date(v.departure)||!date(v.eta)||Date.parse(v.eta)<=Date.parse(v.departure)||typeof v.inspected!=='boolean'||!str(v.risk,1000)){res.sendStatus(400);return;}
 const route=v.route??[];if(!Array.isArray(route)||route.length>200||route.some((p:any)=>!Array.isArray(p)||p.length!==2||!num(p[0],-85,85)||!num(p[1],-180,180))||(route.length!==0&&route.length<2)||(route.length>0&&!num(v.corridorMeters,100,10000))){res.sendStatus(400);return;}
 data={imei:v.imei,origin:v.origin,destination:v.destination,driver:v.driver,departure:v.departure,eta:v.eta,inspected:v.inspected,risk:v.risk,route,corridorMeters:route.length?v.corridorMeters:null,status:'requested'};
 }else if(k==='sos-config'){
 if(!validImei(req,v.imei)||!Number.isInteger(v.ioId)||!num(v.ioId,1,65535)||!str(v.activeValue,40)||v.confirmed!==true){res.sendStatus(400);return;}
 data={imei:v.imei,ioId:v.ioId,activeValue:v.activeValue,status:'active'};
 }else if(k==='incidents'){
 if(!validImei(req,v.imei)||!str(v.description,1000)||!['urgent','normal'].includes(v.priority)){res.sendStatus(400);return;}
 data={imei:v.imei,description:v.description,priority:v.priority,status:'open',source:'manual'};
 }else{
 if(!validImei(req,v.imei)||!['fuel','maintenance','other','revenue'].includes(v.category)||!num(v.amount,0.001,1e9)||!date(v.date)||!str(v.description)){res.sendStatus(400);return;}
 data={imei:v.imei,category:v.category,amount:v.amount,date:v.date,description:v.description,status:'recorded'};
 }
 try{await ensureOilOperationsTables();const id=randomUUID();await pool!.query(`WITH s AS (INSERT INTO fleet_oil_records(id,company_id,kind,data) VALUES($1,$2,$3,$4::jsonb) RETURNING *) INSERT INTO fleet_oil_records_audit(company_id,record_id,actor,action,data) SELECT company_id,id,$5,'create',data FROM s`,[id,a.companyId,k,JSON.stringify(data),a.user]);res.status(201).json({id,data})}catch{res.sendStatus(503)}
 });
 app.patch('/api/oil-operations/:kind/:id',async(req,res)=>{
 const a=guard(req,res);if(!a)return;const k=String(req.params.kind),id=String(req.params.id),status=req.body?.status;
 if(!kindOk(k)||!/^[0-9a-f-]{36}$/i.test(id)||typeof status!=='string'){res.sendStatus(400);return;}
 const transitions:Record<string,Record<string,string[]>>={fences:{active:['archived']},'sos-config':{active:['archived']},journeys:{requested:['approved','cancelled'],approved:['active','cancelled'],active:['completed','cancelled']},incidents:{open:['acknowledged'],acknowledged:['closed']}};
 const allowed=Object.entries(transitions[k]||{}).filter(([,next])=>next.includes(status)).map(([prev])=>prev);
 if(!allowed.length){res.sendStatus(400);return;}
 try{await ensureOilOperationsTables();const q=await pool!.query(`WITH s AS (UPDATE fleet_oil_records SET data=data||jsonb_build_object('status',$4::text,'lastActionAt',now(),'lastActor',$6::text),updated_at=now() WHERE company_id=$1 AND kind=$2 AND id=$3::uuid AND data->>'status'=ANY($5::text[]) AND ($4::text<>'approved' OR data->>'inspected'='true') RETURNING *) INSERT INTO fleet_oil_records_audit(company_id,record_id,actor,action,data) SELECT company_id,id,$6,$4,data FROM s RETURNING record_id`,[a.companyId,k,id,status,allowed,a.user]);if(!q.rowCount){res.sendStatus(409);return;}res.json({success:true})}catch{res.sendStatus(503)}
 });
}
