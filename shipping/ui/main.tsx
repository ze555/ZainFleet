import {createRoot} from 'react-dom/client'
import {useState,useEffect} from 'react'
import type {User} from '../types'
import {api,configure} from './client'
import './base.css'
import {Spinner} from './Shared'
import {TrackingPage} from './Tracking'
import {Login} from './Login'
import {Workspace} from './Workspace'

function App() {
  const [user, setUser] = useState<User | null>(null)
  const [boot, setBoot] = useState<'pending'|'ok'|'offline'>('pending')
  const tracking = /^\/track(?:\/([^/]*))?\/?$/i.exec(location.pathname)
  useEffect(()=>{
    configure().then(async ()=>{
      if (!tracking) setUser(await api<User>('/me').catch(()=>null))
      setBoot('ok')
    }).catch(()=>setBoot('offline'))
    function expire(){ setUser(null) }
    window.addEventListener('session-expired',expire)
    return ()=> window.removeEventListener('session-expired',expire)
  },[])
  if (boot==='pending') return <Spinner/>
  if (boot==='offline') return <div className="empty-state">تعذّر الاتصال بالخادم<button className="btn" onClick={()=>location.reload()}>إعادة المحاولة</button></div>
  if (tracking) return <TrackingPage code={tracking[1] || ''}/>
  if (!user) return <Login login={setUser}/>
  return <Workspace user={user} logout={()=>setUser(null)}/>
}

createRoot(document.getElementById('root')!).render(<App/>)
