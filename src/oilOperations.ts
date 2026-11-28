import type {Express,Request,Response} from 'express';
import {randomUUID} from 'node:crypto';
import {pool} from './db/postgres.js';
type Actor={user:string;companyId:string|null};
type Deps={manager:(req:Request)=>Actor|null;access:(req:Request,imei:string)=>boolean;devices:(req:Request)=>{imei:string}[]};
const kinds=['fences','journeys','incidents','costs'] as const;
const str=(v:unknown,n=200)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const num=(v:any,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
let ready:Promise<unknown>|null=null;
function init(){if(!pool)throw Error('DB unavailable');return ready??=pool.query(`
CREATE TABLE IF NOT EXISTS fleet_oil_records(id uuid PRIMARY KEY,company_id text NOT NULL,kind text NOT NULL,data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS fleet_oil_records_company_kind ON fleet_oil_records(company_id,kind,updated_at DESC);
CREATE TABLE IF NOT EXISTS fleet_oil_records_audit(id bigserial PRIMARY KEY,company_id text NOT NULL,record_id uuid NOT NULL,actor text NOT NULL,action text NOT NULL,data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
`).catch(e=>{ready=null;throw e})}
export function attachOilOperations(app:Express,deps:Deps){
 const guard=(req:Request,res:Response)=>{const a=deps.manager(req);if(!a?.companyId){res.sendStatus(403);return null;}return a as {user:string;companyId:string};};
 const kindOk=(k:string)=>kinds.includes(k as typeof kinds[number]);
 const validImei=(req:Request,v:any)=>typeof v==='string'&&deps.access(req,v)&&deps.devices(req).some(d=>d.imei===v);
 app.get('/api/oil-operations/:kind',async(req,res)=>{
 const a=guard(req,res);if(!a)return;const k=String(req.params.kind);if(!kindOk(k)){res.sendStatus(404);return;}
 try{await init();const q=await pool!.query('SELECT id,data,created_at,updated_at FROM fleet_oil_records WHERE company_id=$1 AND kind=$2 ORDER BY updated_at DESC LIMIT 500',[a.companyId,k]);res.setHeader('Cache-Control','no-store');res.json(q.rows)}catch{res.sendStatus(503)}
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
 data={imei:v.imei,origin:v.origin,destination:v.destination,driver:v.driver,departure:v.departure,eta:v.eta,inspected:v.inspected,risk:v.risk,status:'requested'};
 }else if(k==='incidents'){
 if(!validImei(req,v.imei)||!str(v.description,1000)||!['urgent','normal'].includes(v.priority)){res.sendStatus(400);return;}
 data={imei:v.imei,description:v.description,priority:v.priority,status:'open',source:'manual'};
 }else{
 if(!validImei(req,v.imei)||!['fuel','maintenance','other','revenue'].includes(v.category)||!num(v.amount,0.001,1e9)||!date(v.date)||!str(v.description)){res.sendStatus(400);return;}
 data={imei:v.imei,category:v.category,amount:v.amount,date:v.date,description:v.description,status:'recorded'};
 }
 try{await init();const id=randomUUID();await pool!.query(`WITH s AS (INSERT INTO fleet_oil_records(id,company_id,kind,data) VALUES($1,$2,$3,$4::jsonb) RETURNING *) INSERT INTO fleet_oil_records_audit(company_id,record_id,actor,action,data) SELECT company_id,id,$5,'create',data FROM s`,[id,a.companyId,k,JSON.stringify(data),a.user]);res.status(201).json({id,data})}catch{res.sendStatus(503)}
 });
 app.patch('/api/oil-operations/:kind/:id',async(req,res)=>{
 const a=guard(req,res);if(!a)return;const k=String(req.params.kind),id=String(req.params.id),status=req.body?.status;
 if(!kindOk(k)||!/^[0-9a-f-]{36}$/i.test(id)||typeof status!=='string'){res.sendStatus(400);return;}
 const transitions:Record<string,Record<string,string[]>>={fences:{active:['archived']},journeys:{requested:['approved','cancelled'],approved:['active','cancelled'],active:['completed','cancelled']},incidents:{open:['acknowledged'],acknowledged:['closed']}};
 const allowed=Object.entries(transitions[k]||{}).filter(([,next])=>next.includes(status)).map(([prev])=>prev);
 if(!allowed.length){res.sendStatus(400);return;}
 try{await init();const q=await pool!.query(`WITH s AS (UPDATE fleet_oil_records SET data=data||jsonb_build_object('status',$4::text,'lastActionAt',now(),'lastActor',$6::text),updated_at=now() WHERE company_id=$1 AND kind=$2 AND id=$3::uuid AND data->>'status'=ANY($5::text[]) AND ($4::text<>'approved' OR data->>'inspected'='true') RETURNING *) INSERT INTO fleet_oil_records_audit(company_id,record_id,actor,action,data) SELECT company_id,id,$6,$4,data FROM s RETURNING record_id`,[a.companyId,k,id,status,allowed,a.user]);if(!q.rowCount){res.sendStatus(409);return;}res.json({success:true})}catch{res.sendStatus(503)}
 });
}
