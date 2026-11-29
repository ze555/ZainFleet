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
 const send=async()=>{if(!supported()||Notification.permission!=='granted')return;setBusy(true);setMessage('');try{
 const reg=await navigator.serviceWorker.register('/zf-notifications-sw.js',{scope:'/'});
 const active=reg.active?reg:await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('worker timeout')),12000))]);
 if(!active.active?.scriptURL.endsWith('/zf-notifications-sw.js'))throw Error('worker not ready');
 const sample=samples[selected];
 await active.showNotification('ZainFleet AI | تجريبي — '+sample.title,{body:sample.body+' · بيانات عرض فقط',tag:'zf-demo-'+Date.now(),icon:'/zf-notification-icon.svg',badge:'/zf-notification-icon.svg',lang:'ar',dir:'rtl',data:{demo:true},...({vibrate:[180,80,180]} as object)});
 setMessage('تم طلب عرض إشعار النظام. تحقق من شريط إشعارات الهاتف.');
 }catch{setMessage('تعذر عرض الإشعار. تحقق من دعم المتصفح وإذن الإشعارات.')}finally{setBusy(false)}};
 return <section dir="rtl" style={{background:'#fff',color:'#142e50',border:'1px solid #d6e2ef',borderRadius:16,padding:16,display:'grid',gap:12,marginBottom:12}}>
 <header style={{display:'flex',alignItems:'center',gap:10}}><span style={{background:'#e3f1ff',color:'#0879e5',padding:10,borderRadius:12}}><Bell size={23}/></span><div><h2 style={{fontWeight:700,fontSize:19}}>إشعارات الهاتف — DEMO</h2><p style={{fontSize:12,color:'#526d88'}}>إشعار نظام محلي حقيقي، دون Firebase</p></div></header>
 <p style={{fontSize:13,color:'#526d88'}}>حالة الإذن: {permission==='granted'?'مسموح':permission==='denied'?'محظور':permission==='unsupported'?'غير مدعوم':'لم يتم التفعيل'}</p>
 <button type="button" disabled={permission==='granted'||permission==='unsupported'} onClick={()=>void enable()} style={{background:'#0879e5',color:'white',padding:12,borderRadius:10,display:'flex',justifyContent:'center',gap:8,opacity:permission==='granted'||permission==='unsupported'?.6:1}}>{permission==='granted'?<CheckCircle2 size={19}/>:<Smartphone size={19}/>} {permission==='granted'?'الإشعارات مفعلة':'تفعيل إشعارات الهاتف'}</button>
 <label style={{fontSize:13,fontWeight:600}}>نوع الإشعار التجريبي<select value={selected} onChange={e=>setSelected(Number(e.target.value))} style={{display:'block',width:'100%',background:'#f4f8fd',color:'#142e50',border:'1px solid #d6e2ef',borderRadius:10,padding:10,marginTop:6}}>{samples.map((v,i)=><option key={i} value={i}>{v.title}</option>)}</select></label>
 <div style={{background:'#eef5fc',borderRadius:12,padding:12}}><strong>{samples[selected].title}</strong><p style={{fontSize:13}}>{samples[selected].body}</p></div>
 <button type="button" disabled={busy||permission!=='granted'} onClick={()=>void send()} style={{background:'#0879e5',color:'white',padding:12,borderRadius:10,opacity:busy||permission!=='granted'?.5:1}}>{busy?'جارٍ الإرسال':'إرسال إشعار تجريبي'}</button>
 {message&&<p role="status" style={{fontSize:13,color:'#244b75'}}>{message}</p>}
 <p style={{fontSize:12,color:'#526d88'}}>التجربة يدوية من هذه الصفحة فقط. استقبال أحداث جديدة عند إغلاق الصفحة يحتاج ربط FCM. الصوت والاهتزاز حسب إعدادات الهاتف.</p>
 </section>;
}
