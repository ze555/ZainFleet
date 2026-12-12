import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
async function freePort(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p}
test('shipment lifecycle, isolation, OTP, COD and persistence',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'zainship-')),port=await freePort(),origin='http://127.0.0.1:'+port;
 let child;const password='test-password-12345',passwordless=process.env.TEST_PASSWORDLESS==='true';
 async function stop(){if(child&&child.exitCode===null){const c=child;await new Promise(r=>{c.once('exit',r);c.kill()})}}
 t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true})});
 async function start(){child=spawn(process.execPath,['server.mjs'],{env:{...process.env,NODE_ENV:'test',PORT:String(port),APP_ORIGIN:origin,DB_PATH:join(dir,'db.sqlite'),DEMO_MODE:'true',DEMO_PASSWORDLESS:passwordless?'true':'false',ADMIN_PASSWORD:password,DEMO_PASSWORD:password},stdio:'ignore'});for(let i=0;i<100;i++){try{if((await fetch(origin+'/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,100))}throw Error('Server failed to start')}
 async function req(path,body,cookie){const headers={};if(cookie)headers.Cookie=cookie;if(body!==undefined){headers.Origin=origin;headers['Content-Type']='application/json'}const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(username){const r=await req('/login',{username,password:passwordless?'':password});assert.equal(r.status,200);return r.cookie}
 await start();
 const admin=await login('admin'),ops=await login('ops'),driver=await login('driver'),finance=await login('finance'),merchant=await login('merchant'),warehouse=await login('warehouse');
 const r=await req('/resources',undefined,admin);
 const ship=await req('/shipments',{sender:'S',recipient:'R',phone:'000',address:'A',origin:'Tripoli',destination:'Misrata',description:'Box',weight:1,pieces:1,fee:10,cod:50,priority:'normal',due_at:new Date(Date.now()+86400000).toISOString()},ops);
 assert.equal(ship.status,201);const s=ship.data,path='/shipments/'+s.id;
 assert.equal((await req(path,undefined,merchant)).status,404);
 assert.equal((await req(path,undefined,driver)).status,404);
 assert.equal((await req(path+'/move',{status:'delivered'},ops)).status,409);
 assert.equal((await req(path+'/move',{status:'received',hub_id:r.data.hubs[0].id},warehouse)).status,200);
 assert.equal((await req(path+'/assign',{driver_id:r.data.drivers[0].id,vehicle_id:r.data.vehicles[0].id},ops)).status,200);
 assert.equal((await req(path+'/settle',{reference:'x'},finance)).status,409);
 assert.equal((await req(path+'/move',{status:'out_for_delivery'},driver)).status,200);
 assert.equal((await req('/location',{lat:32.88,lng:13.19},driver)).status,200);
 const track='/track/'+s.public_token;
 assert.equal((await req(track)).data.location.lat,32.88);
 assert.equal((await req(track)).data.phone,undefined);
 assert.equal((await req(track+'/confirm',{otp:s.otp==='000000'?'111111':'000000'})).status,400);
 assert.equal((await req(track+'/confirm',{otp:s.otp})).status,200);
 assert.equal((await req(track)).data.location,null);
 assert.equal((await req(path+'/settle',{reference:'RECEIPT-1'},finance)).status,200);
 assert.equal((await req(path+'/settle',{reference:'RECEIPT-2'},finance)).status,409);
 await stop();await start();
 assert.equal((await req(track)).data.status,'delivered');
 const fresh=await login('admin');
 assert.ok((await req(path,undefined,fresh)).data.shipment.settled_at);
});
