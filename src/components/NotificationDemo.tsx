import React,{useState,useEffect} from 'react';
import {Bell,Smartphone,CheckCircle2} from 'lucide-react';
const samples=[
 {title:'تجاوز السرعة',body:'Toyota Fortuner — 108 كم/س، الحد 80 كم/س'},
 {title:'خارج النطاق الجغرافي',body:'Toyota Hilux — خارج حدود الموقع المحدد'},
 {title:'ارتفاع حرارة المحرك',body:'Hyundai Sonata — 112°C'},
 {title:'انخفاض الوقود',body:'Hyundai Sonata — مستوى الوقود 12%'},
 {title:'صيانة مستحقة',body:'Kia Sportage — مراجعة الصيانة الدورية'},
 {title:'استغاثة SOS',body:'بلاغ استغاثة افتراضي — لا يوجد حادث حقيقي'}
];
const supported=()=>window.isSecureContext&&'Notification' in window&&'serviceWorker' in navigator;
export function NotificationDemo(){
 const [permission,setPermission]=useState(()=>supported()?Notification.permission:'unsupported');
 const [selected,setSelected]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{const refresh=()=>setPermission(supported()?Notification.permission:'unsupported');window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[]);
 const enable=async()=>{if(!supported()){setMessage('هذا المتصفح لا يدعم إشعارات النظام عبر HTTPS');return;}try{const p=await Notification.requestPermission();setPermission(p);setMessage(p==='granted'?'تم السماح بالإشعارات':p==='denied'?'الإذن محظور. فعّله من إعدادات الموقع في المتصفح.':'لم يتم منح الإذن')}catch{setMessage('تعذر طلب الإذن')}};
 const send=async()=>{if(!supported()){setMessage('المتصفح لا يدعم إشعارات النظام');return;}setBusy(true);setMessage('');try{
 const p=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;setPermission(p);if(p!=='granted')throw Error('إذن الموقع: '+p);
 const check=await fetch('/zf-notifications-sw.js',{cache:'no-store'});if(!check.ok||!/(javascript|ecmascript)/i.test(check.headers.get('content-type')||''))throw Error('ملف Service Worker غير متاح أو نوعه غير صحيح');
 const reg=await navigator.serviceWorker.register('/zf-notifications-sw.js',{scope:'/'});
 const deadline=Date.now()+15000;while(!reg.active||reg.active.state!=='activated'){if(Date.now()>deadline)throw Error('انتهت مهلة تفعيل Service Worker');await new Promise(resolve=>setTimeout(resolve,200));}
 if(!reg.active.scriptURL.endsWith('/zf-notifications-sw.js'))throw Error('Service Worker مختلف');
 const sample=samples[selected];
 await reg.showNotification('ZainFleet AI — تجريبي',{body:sample.title+' — '+sample.body,tag:'zf-demo-'+Date.now(),lang:'ar',dir:'rtl',data:{demo:true},...({vibrate:[180,80,180]} as object)});
 const visible=await reg.getNotifications();
 setMessage('قبل المتصفح طلب الإشعار. عدد الإشعارات المسجلة: '+visible.length+' — اسحب شريط الإشعارات. إذا لم يظهر، فعّل إشعارات Chrome من إعدادات Android.');
 }catch(e){setMessage('تعذر عرض الإشعار: '+(e instanceof Error?e.message:String(e)))}finally{setBusy(false)}};
 return <section dir="rtl" style={{background:'#fff',color:'#142e50',border:'1px solid #d6e2ef',borderRadius:16,padding:16,display:'grid',gap:12,marginBottom:12}}>
 <header style={{display:'flex',alignItems:'center',gap:10}}><span style={{background:'#e3f1ff',color:'#0879e5',padding:10,borderRadius:12}}><Bell size={23}/></span><div><h2 style={{fontWeight:700,fontSize:19}}>إشعارات الهاتف — DEMO</h2><p style={{fontSize:12,color:'#526d88'}}>إشعار نظام محلي حقيقي، دون Firebase</p></div></header>
 <p style={{fontSize:13,color:'#526d88'}}>حالة الإذن: {permission==='granted'?'مسموح':permission==='denied'?'محظور':permission==='unsupported'?'غير مدعوم':'لم يتم التفعيل'}</p>
 <button type="button" disabled={permission==='granted'||permission==='unsupported'} onClick={()=>void enable()} style={{background:'#0879e5',color:'white',padding:12,borderRadius:10,display:'flex',justifyContent:'center',gap:8,opacity:permission==='granted'||permission==='unsupported'?.6:1}}>{permission==='granted'?<CheckCircle2 size={19}/>:<Smartphone size={19}/>} {permission==='granted'?'الإشعارات مفعلة':'تفعيل إشعارات الهاتف'}</button>
 <label style={{fontSize:13,fontWeight:600}}>نوع الإشعار التجريبي<select value={selected} onChange={e=>setSelected(Number(e.target.value))} style={{display:'block',width:'100%',background:'#f4f8fd',color:'#142e50',border:'1px solid #d6e2ef',borderRadius:10,padding:10,marginTop:6}}>{samples.map((v,i)=><option key={i} value={i}>{v.title}</option>)}</select></label>
 <div style={{background:'#eef5fc',borderRadius:12,padding:12}}><strong>{samples[selected].title}</strong><p style={{fontSize:13}}>{samples[selected].body}</p></div>
 <button type="button" disabled={busy||permission==='unsupported'} onClick={()=>void send()} style={{background:'#0879e5',color:'white',padding:12,borderRadius:10,opacity:busy||permission==='unsupported'?.5:1}}>{busy?'جارٍ الإرسال':'إرسال إشعار تجريبي'}</button>
 {message&&<p role="status" style={{fontSize:13,color:'#244b75'}}>{message}</p>}
 <p style={{fontSize:12,color:'#526d88'}}>على Android: الإعدادات ← التطبيقات ← Chrome ← الإشعارات ← السماح بالإشعارات، ثم إعدادات الموقع في Chrome ← الإشعارات. التجربة يدوية من هذه الصفحة فقط. استقبال أحداث جديدة عند إغلاق الصفحة يحتاج ربط FCM. الصوت والاهتزاز حسب إعدادات الهاتف.</p>
 </section>;
}
