import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomBytes,randomInt,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
export const now=()=>new Date().toISOString();
export const token=()=>randomBytes(24).toString('hex');
export const digest=s=>createHash('sha256').update(s).digest('hex');
export function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')}
export function verify(p,h){try{const [s,k]=h.split(':');return timingSafeEqual(Buffer.from(k,'hex'),scryptSync(p,s,64))}catch{return false}}
const path=process.env.DB_PATH||'./data/zainship.sqlite';
if(process.env.NODE_ENV==='production'&&!process.env.DB_PATH)throw Error('Set DB_PATH to a persistent volume');
mkdirSync(dirname(path),{recursive:true});
export const db=new DatabaseSync(path);
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL,pass TEXT NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id),expires TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hubs(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,city TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS vehicles(id INTEGER PRIMARY KEY,plate TEXT UNIQUE NOT NULL,label TEXT NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS shipments(id INTEGER PRIMARY KEY,tracking TEXT UNIQUE NOT NULL,public_token TEXT UNIQUE NOT NULL,merchant_id INTEGER REFERENCES users(id),sender TEXT NOT NULL,recipient TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,origin TEXT NOT NULL,destination TEXT NOT NULL,description TEXT NOT NULL,weight REAL NOT NULL,pieces INTEGER NOT NULL,fee INTEGER NOT NULL,cod INTEGER NOT NULL,priority TEXT NOT NULL,status TEXT NOT NULL,hub_id INTEGER REFERENCES hubs(id),driver_id INTEGER REFERENCES users(id),vehicle_id INTEGER REFERENCES vehicles(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,due_at TEXT NOT NULL,otp_hash TEXT NOT NULL,otp_tries INTEGER DEFAULT 0,delivered_at TEXT,proof TEXT,demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,shipment_id INTEGER REFERENCES shipments(id),actor TEXT NOT NULL,state TEXT NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS locations(driver_id INTEGER PRIMARY KEY REFERENCES users(id),lat REAL NOT NULL,lng REAL NOT NULL,at TEXT NOT NULL,demo INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS settlements(shipment_id INTEGER PRIMARY KEY REFERENCES shipments(id),amount INTEGER NOT NULL,actor INTEGER REFERENCES users(id),at TEXT NOT NULL,reference TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ship_status ON shipments(status,driver_id); CREATE INDEX IF NOT EXISTS ship_due ON shipments(due_at); CREATE INDEX IF NOT EXISTS event_ship ON events(shipment_id,id);`);
export const one=(sql,...p)=>db.prepare(sql).get(...p);
export const all=(sql,...p)=>db.prepare(sql).all(...p);
export const run=(sql,...p)=>db.prepare(sql).run(...p);
export function tx(f){db.exec('BEGIN IMMEDIATE');try{const x=f();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}
export function audit(actor,action,target){run('INSERT INTO audit(actor,action,target,at) VALUES(?,?,?,?)',actor,action,String(target),now())}
export function event(id,actor,state,note){run('INSERT INTO events(shipment_id,actor,state,note,at) VALUES(?,?,?,?,?)',id,actor,state,note,now())}
export function makeOtp(){return String(randomInt(100000,1000000))}
export function createShipment(x,actor,demo=0){const otp=makeOtp(), pub=token(), t='ZS-'+randomBytes(6).toString('hex').toUpperCase(),at=now();
const r=run('INSERT INTO shipments(tracking,public_token,merchant_id,sender,recipient,phone,address,origin,destination,description,weight,pieces,fee,cod,priority,status,created_at,updated_at,due_at,otp_hash,demo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',t,pub,x.merchant_id??null,x.sender,x.recipient,x.phone,x.address,x.origin,x.destination,x.description,x.weight,x.pieces,x.fee,x.cod,x.priority,'created',at,at,x.due_at,digest(pub+otp),demo);
const id=Number(r.lastInsertRowid);event(id,actor,'created','تم تسجيل الشحنة');audit(actor,'shipment.create',t);return {id,tracking:t,public_token:pub,otp}}
export const demoMode=process.env.DEMO_MODE==='true';
export const passwordless=demoMode&&process.env.DEMO_PASSWORDLESS==='true';
if(process.env.DEMO_PASSWORDLESS==='true'&&!demoMode)throw Error('Passwordless access requires demo mode');
if(!demoMode&&one('SELECT id FROM shipments WHERE demo=1 LIMIT 1'))throw Error('Demo database cannot be used for production');
if(!one('SELECT id FROM users LIMIT 1')){
 const p=passwordless?token():process.env.ADMIN_PASSWORD;
 if(!p||p.length<12)throw Error('ADMIN_PASSWORD (12+ characters) required for first boot');
 tx(()=>{run('INSERT INTO users(username,name,role,pass) VALUES(?,?,?,?)','admin','مدير النظام','admin',passwordHash(p));
 if(demoMode){const dp=passwordless?token():process.env.DEMO_PASSWORD;if(!dp||dp.length<12)throw Error('DEMO_PASSWORD (12+ characters) required for demo seed');
 for(const [u,n,r] of [['ops','مدير العمليات','ops'],['warehouse','أمين المخزن','warehouse'],['driver','سائق تجريبي','driver'],['finance','المحاسب','finance'],['support','خدمة العملاء','support'],['merchant','متجر تجريبي','merchant']])run('INSERT INTO users(username,name,role,pass) VALUES(?,?,?,?)',u,n,r,passwordHash(dp));
 run('INSERT INTO hubs(name,city) VALUES(?,?)','المركز الرئيسي','طرابلس');run('INSERT INTO hubs(name,city) VALUES(?,?)','فرع مصراتة','مصراتة');run('INSERT INTO vehicles(plate,label) VALUES(?,?)','DEMO-001','مركبة تجريبية');
 const driver=one("SELECT id FROM users WHERE username='driver'").id, merchant=one("SELECT id FROM users WHERE username='merchant'").id;
 const examples=['created','received','in_transit','at_hub','assigned','out_for_delivery','failed','delivered','returned'];
 for(let i=0;i<examples.length;i++){const status=examples[i],s=createShipment({merchant_id:merchant,sender:'متجر تجريبي',recipient:'عميل تجريبي '+(i+1),phone:'0000000000',address:'عنوان تجريبي',origin:'طرابلس',destination:i%2?'مصراتة':'طرابلس',description:'طرد تجريبي',weight:1+i/2,pieces:1,fee:15000,cod:50000+i*10000,priority:i%3?'normal':'express',due_at:new Date(Date.now()+86400000*(i%3-1)).toISOString()},'demo',1);
 const paths={created:[],received:['received'],in_transit:['received','in_transit'],at_hub:['received','in_transit','at_hub'],assigned:['received','assigned'],out_for_delivery:['received','assigned','out_for_delivery'],failed:['received','assigned','out_for_delivery','failed'],delivered:['received','assigned','out_for_delivery','delivered'],returned:['received','assigned','out_for_delivery','failed','returned']};
 for(const step of paths[status])event(s.id,'demo',step,'حدث تجريبي');
 run('UPDATE shipments SET status=?,driver_id=?,vehicle_id=?,hub_id=?,delivered_at=?,proof=? WHERE id=?',status,['assigned','out_for_delivery','failed','delivered'].includes(status)?driver:null,['assigned','out_for_delivery','failed','delivered'].includes(status)?1:null,1,status==='delivered'?now():null,status==='delivered'?'إثبات تجريبي':null,s.id)}
 run('INSERT INTO locations(driver_id,lat,lng,at,demo) VALUES(?,?,?,?,1)',driver,32.887,13.191,now());
 }});
}
