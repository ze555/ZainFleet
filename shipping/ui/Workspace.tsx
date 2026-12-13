import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowUpLeft, Bell, CalendarDays, ChartNoAxesCombined, ChevronLeft, CircleUserRound, LayoutDashboard,
  LogOut, MapPinned, Menu, Package, PackageSearch, Plus, RefreshCw, Search, Truck, UsersRound,
  Wallet, X, TriangleAlert, Boxes, CircleCheck, type LucideIcon,
} from 'lucide-react'
import { roles, type User, type Shipment, type Role } from '../types'
import { api, demo, today, type PageProps } from './client'
import { Brand, Empty, Modal, Spinner } from './Shared'
import { Driver, Customer } from './Tracking'
import { Admin, Vehicles, Profile } from './Admin'
import { Reports, Payments } from './Reports'
import { CreateShipment, ShipmentDetail, Shipments } from './Shipments'
import { Dashboard } from './Dashboard'
import { Fleet } from './Fleet'
import './workspace.css'

type Section = 'dashboard'|'shipments'|'fleet'|'vehicles'|'admin'|'reports'|'payments'|'driver'|'customer'|'profile'
const staff:Role[]=['admin','manager','warehouse','finance']
const management:Role[]=['admin','manager']
const office:Role[]=['admin','manager','finance']
const links: {key:Section, title:string, icon:LucideIcon, roles:Role[], group:string}[]=[
  {key:'dashboard',title:'لوحة التحكم',icon:LayoutDashboard,roles:staff,group:'الرئيسية'},
  {key:'shipments',title:'الشحنات',icon:Package,roles:staff,group:'الرئيسية'},
  {key:'fleet',title:'خريطة التوصيل',icon:MapPinned,roles:management,group:'الرئيسية'},
  {key:'vehicles',title:'المركبات',icon:Truck,roles:staff,group:'الرئيسية'},
  {key:'driver',title:'مهام التوصيل',icon:Truck,roles:['driver'],group:'الرئيسية'},
  {key:'customer',title:'شحناتي',icon:Boxes,roles:['customer'],group:'الرئيسية'},
  {key:'payments',title:'التحصيل والتسوية',icon:Wallet,roles:office,group:'الإدارة'},
  {key:'reports',title:'التقارير والتحليلات',icon:ChartNoAxesCombined,roles:office,group:'الإدارة'},
  {key:'admin',title:'المستخدمون',icon:UsersRound,roles:['admin'],group:'الإدارة'},
  {key:'profile',title:'حسابي',icon:CircleUserRound,roles:Object.keys(roles) as Role[],group:'الحساب'}
]
type WindowState = null|'create'|'alerts'|number
const date = new Intl.DateTimeFormat('ar-LY-u-nu-latn',{timeZone:'Africa/Tripoli',weekday:'long',day:'numeric',month:'long',year:'numeric'})

export function Workspace({user:initial, logout}:{user:User,logout:()=>void}) {
  const [user,setUser]=useState(initial)
  const [hash,setHash]=useState(location.hash.slice(1))
  const [menu,setMenu]=useState(false)
  const [shipments,setShipments]=useState<Shipment[]>([])
  const [loaded,setLoaded]=useState(false)
  const [error,setError]=useState('')
  const [toast,setToast]=useState('')
  const [popup,setPopup]=useState<WindowState>(null)
  const [search,setSearch]=useState('')
  const [updating,setUpdating]=useState(false)
  const [filter,setFilter]=useState({status:'',q:''})
  const sequence=useRef(0)
  const searchBox=useRef<HTMLInputElement>(null)
  const nav=links.filter(l=>l.roles.includes(user.role))
  const current=nav.find(l=>l.key===hash)||nav[0]
  const section=current.key
  const canCreate=management.includes(user.role)
  const canSearch=staff.includes(user.role)

  const refresh=useCallback(async()=>{
    const run=++sequence.current
    try{
      const [account, rows]=await Promise.all([api<User>('/me'),api<Shipment[]>('/shipments')])
      if (run!==sequence.current) return
      if (account.id!==initial.id || account.role!==initial.role) {location.reload();return}
      setShipments(rows)
      setUser(account)
      setError('')
      setLoaded(true)
    } catch(e){if (run===sequence.current) setError((e as Error).message)}
  },[initial.id,initial.role])
  const close=useCallback(()=>setPopup(null),[])
  const open=useCallback((id:number)=>setPopup(id),[])
  const create=()=>setPopup('create')
  const notify=useCallback((message:string)=>setToast(message),[])
  const props:PageProps={user,shipments,refresh,open,notify}
  const overdue=shipments.filter(s=>!['delivered','returned','cancelled'].includes(s.status)&&s.due_date<today())
  const alerts=[
    ...overdue.map(s=>({s,reason:'تجاوز موعد التسليم'})),
    ...shipments.filter(s=>s.status==='failed'&&!overdue.includes(s)).map(s=>({s,reason:'تعذّر التسليم'})),
    ...shipments.filter(s=>s.status==='created').map(s=>({s,reason:'بانتظار الاستلام في المستودع'})),
  ]
  useEffect(()=>{
    function hashChange(){setHash(location.hash.slice(1));setMenu(false);setPopup(null);window.scrollTo(0,0)}
    function key(e:KeyboardEvent) {
      if (e.key==='Escape') setMenu(false)
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k' && searchBox.current && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        searchBox.current.focus()
      }
    }
    function foreground(){ if (!document.hidden) void refresh() }
    const timer=setInterval(foreground,30_000)
    document.addEventListener('visibilitychange',foreground)
    window.addEventListener('hashchange',hashChange)
    window.addEventListener('keydown',key)
    void refresh()
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('hashchange',hashChange);window.removeEventListener('keydown',key)}
  },[refresh])
  useEffect(()=>{
    document.title=current.title+' | ZainShip'
  },[current])
  useEffect(()=>{
    if(!toast) return
    const timer=setTimeout(()=>setToast(''),3600)
    return ()=>clearTimeout(timer)
  },[toast])
  function list(status='',q=''){
    setFilter({status,q})
    location.hash='shipments'
    setPopup(null)
    setMenu(false)
    window.scrollTo(0,0)
  }
  function go(key:Section) {
    if(key==='shipments') return list()
    location.hash=key
    setMenu(false)
  }
  async function exit() {
    try {
      await api('/logout',{})
      history.replaceState({},'', '/')
      logout()
    } catch(e){setError((e as Error).message)}
  }
  function find(e:FormEvent) {
    e.preventDefault()
    const value=search.trim()
    const exact=shipments.find(s=>s.code===value.toUpperCase())
    setSearch('')
    if (exact) return open(exact.id)
    list('',value)
  }
  const avatar=<span className="avatar">{user.name.split(' ').slice(0,2).map(w=>w[0]).join(' ')}</span>
  return <div className="workspace">
    {menu && <button className="sidebar-scrim" aria-label="إغلاق القائمة" onClick={()=>setMenu(false)}/>}
    <aside className={'sidebar no-print'+(menu?' expanded':'')}>
      <div className="side-brand"><a href={'#'+nav[0].key} onClick={()=>setMenu(false)}><Brand/></a>
        <button className="icon-btn mobile-only" aria-label="إغلاق" onClick={()=>setMenu(false)}><X/></button>
      </div>
      <nav>
        {nav.map(({key,title,icon:Icon,group},i)=><div key={key}>
          {group!==nav[i-1]?.group && <div className="nav-group">{group}</div>}
          <button className="nav-item" aria-current={key===section?'page':undefined} onClick={()=>go(key)}>
            <Icon size={20}/>{title}
            {key==='shipments' && overdue.length>0 && <span title="شحنات متأخرة">{overdue.length}</span>}
          </button>
        </div>)}
        <a href="/track" target="_blank" rel="noreferrer" className="nav-item"><PackageSearch size={20}/>تتبّع شحنة<ArrowUpLeft className="external" size={16}/></a>
      </nav>
      <footer>
        {demo && <div className="demo-info"><i/> بيانات تجريبية</div>}
        <div className="side-account">
          <button onClick={()=>go('profile')}>{avatar}<span>{user.name}<small>{roles[user.role]}</small></span></button>
          <button className="side-logout" onClick={exit} aria-label="تسجيل الخروج" title="تسجيل الخروج"><LogOut size={18}/></button>
        </div>
      </footer>
    </aside>
    <div className="workspace-body">
      <header className="toolbar no-print">
        <button className="icon-btn mobile-only" aria-label="القائمة" onClick={()=>setMenu(true)}><Menu/></button>
        <div className="mobile-only"><Brand/></div>
        {canSearch ? <form className="global-search" onSubmit={find}>
          <Search size={19}/>
          <input type="search" ref={searchBox} value={search} aria-label="بحث عام" placeholder="ابحث برقم الشحنة أو اسم المستلم..." onChange={e=>setSearch(e.target.value)}/>
          <kbd dir="ltr">Ctrl K</kbd>
        </form>: <strong className="toolbar-role">{roles[user.role]}</strong>}
        <div className="toolbar-end">
          <span className="today"><CalendarDays size={17}/>{date.format(new Date())}</span>
          <button className="icon-btn" aria-label="تحديث البيانات" title="تحديث البيانات" onClick={async()=>{setUpdating(true);await refresh();setUpdating(false)}}><RefreshCw className={updating?'spinning':''}/></button>
          {canSearch && <button className="icon-btn" aria-label="التنبيهات" title="التنبيهات" onClick={()=>setPopup('alerts')}><Bell/>{!!alerts.length && <i/>}</button>}
          <button className="mobile-only" aria-label="حسابي" onClick={()=>go('profile')}>{avatar}</button>
        </div>
      </header>
      <main className="page">
        <div className="page-heading">
          <div><h1>{current.title}</h1>
          {section==='dashboard'&&<p>مرحبًا {user.name.split(' ')[0]}، إليك ملخص حركة الشحنات.</p>}</div>
          {canCreate&&['dashboard','shipments','fleet'].includes(section)&&
            <button onClick={create} className="btn primary no-print"><Plus size={20}/>إضافة شحنة</button>}
        </div>
        {error&&<div className="error workspace-error">{error}<button onClick={refresh}>إعادة المحاولة</button></div>}
        {!loaded ? (!error&&<Spinner/>) :
          section==='dashboard'?<Dashboard {...props} list={list}/>:
          section==='shipments'?<Shipments {...props} search={filter.q} filter={filter.status} create={create}/>:
          section==='driver'?<Driver {...props}/>:
          section==='customer'?<Customer {...props}/>:
          section==='fleet'?<Fleet {...props}/>:
          section==='vehicles'?<Vehicles {...props}/>:
          section==='admin'?<Admin {...props}/>:
          section==='reports'?<Reports {...props}/>:
          section==='payments'?<Payments {...props}/>:<Profile {...props}/>}
      </main>
    </div>
    {popup==='alerts'&&<Modal title="تنبيهات الشحنات" onClose={close}>
      {!alerts.length ? <Empty text="لا توجد شحنات تتطلب المتابعة"/>:alerts.map(({s,reason})=><button key={s.id} className="alert-item" onClick={()=>open(s.id)}>
        <TriangleAlert size={18}/><div>{reason}<small><bdi dir="ltr">{s.code}</bdi> · {s.destination}</small></div><ChevronLeft size={17}/>
      </button>)}
    </Modal>}
    {popup==='create'&&canCreate&&<CreateShipment {...props} onClose={close}/>}
    {typeof popup==='number'&&<ShipmentDetail {...props} key={popup} id={popup} onClose={close}/>}
    {toast&&<div className="toast" role="status"><CircleCheck size={19}/>{toast}</div>}
  </div>
}
