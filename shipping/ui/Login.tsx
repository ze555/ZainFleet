import { useState, type FormEvent } from 'react'
import {ArrowLeft, Eye, EyeOff, LockKeyhole, PackageSearch, UserRound, ChevronDown, FlaskConical} from 'lucide-react'
import {roles, type User} from '../types'
import {api, demo, localDemo} from './client'
import {Brand} from './Shared'
import './login.css'

export function Login({login}:{login:(user:User)=>void}) {
  const [username,setUsername]=useState('')
  const [password,setPassword]=useState('')
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function submit(e:FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try { login(await api<User>('/login',{username,password})) }
    catch(e){setError((e as Error).message)}
    finally {setBusy(false)}
  }
  return <main className="sign-in">
    <div className="login-box">
      <header><Brand/><a className="btn sm" href="/track"><PackageSearch size={17}/> تتبّع شحنة</a></header>
      <form onSubmit={submit}>
        {demo && <span className="demo-tag"><FlaskConical size={16}/> بيئة تجريبية</span>}
        <h1>مرحبًا بعودتك</h1>
        <p className="muted">سجّل الدخول إلى حسابك لمتابعة الشحنات.</p>
        <label className="field">اسم المستخدم
          <span><UserRound size={19}/><input autoComplete="username" autoCapitalize="none" required placeholder="أدخل اسم المستخدم" value={username} onChange={e=>setUsername(e.target.value)}/></span>
        </label>
        <label className="field">كلمة المرور
          <span><LockKeyhole size={19}/><input autoComplete="current-password" required placeholder="أدخل كلمة المرور" type={visible?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)}/>
          <button type="button" onClick={()=>setVisible(!visible)} aria-label={visible?'إخفاء كلمة المرور':'إظهار كلمة المرور'}>{visible?<EyeOff size={19}/>:<Eye size={19}/>}</button></span>
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" className="btn primary" disabled={busy}>{busy?'جارٍ تسجيل الدخول…':'تسجيل الدخول'}<ArrowLeft size={18}/></button>
        {localDemo && <details open>
          <summary>اختر حسابًا للتجربة <ChevronDown size={16}/></summary>
          <div>{Object.entries(roles).map(([value,text])=>
            <button type="button" key={value} className={value===username?'chosen':''} onClick={()=>{setUsername(value);setPassword('ZainDemo2026!');setError('')}}>{text}</button>)}</div>
        </details>}
      </form>
      <footer>للمساعدة في الدخول، تواصل مع مدير النظام.</footer>
    </div>
    <section className="login-scene">
      <div><h2>من المستودع<br/>إلى باب المستلم<span>.</span></h2>
      <p>أدر شحناتك وتابع حركة المندوبين من مكان واحد.</p></div>
    </section>
  </main>
}
