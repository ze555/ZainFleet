import { useState, useMemo, useId } from 'react'
import { ArrowLeft, ArrowDownLeft, Box, CalendarDays, CheckCheck, ChevronDown, ChevronLeft, CircleAlert, Truck, type LucideIcon } from 'lucide-react'
import type { Shipment, Status } from '../types'
import { statuses } from '../types'
import { day, localDay, today, type PageProps } from './client'
import { Badge, Empty } from './Shared'
import './dashboard.css'

type Props = PageProps & { list:(status?:string)=>void }
type Metric = {label:string, status:Status|'', color:string, Icon:LucideIcon}
const metrics:Metric[]=[
  {label:'إجمالي الشحنات',status:'',color:'#2859ed',Icon:Box},
  {label:'قيد التوصيل',status:'in_transit',color:'#ee941d',Icon:Truck},
  {label:'تم التسليم',status:'delivered',color:'#08a77b',Icon:CheckCheck},
  {label:'تعذّر التسليم',status:'failed',color:'#eb5769',Icon:CircleAlert},
]
const active:[Status,string][]=[
  ['created','#9fb7ed'],['received','#8460ec'],['assigned','#1bb8b1'],['in_transit','#2859ed'],['arrived','#ffb24b']
]

function daysInRange(length:number) {
  const end = new Date(today()).getTime()
  return Array.from({length},(_,i)=>new Date(end-86400000*(length-1-i)).toISOString().slice(0,10))
}

// Monotone cubic interpolation with horizontal tangents at the local extrema.
function curve(values:number[], max:number, h:number, w:number) {
  const stride = w/(values.length-1)
  const ys = values.map(v=>h-v/max*h)
  return ys.map((y,i)=>{
    if(!i) return 'M0 '+y
    const x=i*stride
    const slope = (n:number) => {
      const a=ys[n]-ys[n-1], b=ys[n+1]-ys[n]
      return a*b>0 ? 2*a*b/(a+b) : 0
    }
    return ' C'+(x-2*stride/3)+' '+(ys[i-1]+slope(i-1)/3)+' '+(x-stride/3)+' '+(y-slope(i)/3)+' '+x+' '+y
  }).join('')
}

function Totals({shipments,list}:Pick<Props,'shipments'|'list'>) {
  const week=daysInRange(7)
  return <div className="kpis">{metrics.map(({label,status,color,Icon})=>{
    const rows=status?shipments.filter(s=>s.status===status):shipments
    const count=new Map<string,number>()
    rows.forEach(s=>{
      const date=localDay(s.created_at)
      count.set(date,(count.get(date)||0)+1)
    })
    const values=week.map(d=>count.get(d)||0)
    return <button className="card kpi" key={label} onClick={()=>list(status)}>
      <span className="kpi-title"><span style={{color,backgroundColor:color+'14'}}><Icon size={21}/></span>{label}<ArrowDownLeft size={16}/></span>
      <span className="kpi-value"><b>{rows.length.toLocaleString('en-US')}</b>
        <svg viewBox="0 0 92 32" fill="none" aria-label="توزيع هذه الشحنات حسب تاريخ الإنشاء خلال آخر سبعة أيام">
          {values.map((v,i)=>{
            const height=v/Math.max(1,...values)*28
            return <rect key={i} x={i*13+2} y={29-height} width={8} height={height+3} rx={3} fill={color} opacity={v?.78:.16}><title>{day(week[i])+' · '+v}</title></rect>
          })}
        </svg>
      </span>
    </button>
  })}</div>
}

const weekday=new Intl.DateTimeFormat('ar-LY',{weekday:'long',timeZone:'Africa/Tripoli'})
function Chart({shipments}:{shipments:Shipment[]}) {
  const [range,setRange]=useState(7)
  const [hover,setHover]=useState<number|null>(null)
  const id=useId()
  const dates=daysInRange(range)
  const [created,delivered]=useMemo(()=>{
    const starts=new Map<string,number>()
    const ends=new Map<string,number>()
    for (const s of shipments) {
      const d=localDay(s.created_at)
      starts.set(d,(starts.get(d)||0)+1)
      if (s.delivered_at) {
        const finish=localDay(s.delivered_at)
        ends.set(finish,(ends.get(finish)||0)+1)
      }
    }
    return [starts,ends]
  },[shipments])
  const data=[
    {label:'شحنات جديدة',color:'#2859ed',counts:dates.map(d=>created.get(d)||0)},
    {label:'تم تسليمها',color:'#14b592',counts:dates.map(d=>delivered.get(d)||0)}
  ]
  const max=Math.max(4,Math.ceil(Math.max(...data.flatMap(s=>s.counts))/4)*4)
  const x=(i:number)=>i/(range-1)*100+'%'
  return <section className="card trends">
    <div className="dash-title">
      <h2>حركة الشحنات</h2>
      <label className="range"><CalendarDays size={15}/><select aria-label="الفترة الزمنية" value={range} onChange={e=>{setRange(+e.target.value);setHover(null)}}>
        {[7,14,30].map(v=><option key={v} value={v}>{v===7?'آخر 7 أيام':'آخر '+v+' يومًا'}</option>)}
      </select><ChevronDown size={14}/></label>
    </div>
    <div className="trend-key">{data.map(s=><span key={s.label}><i style={{backgroundColor:s.color}}/>{s.label}</span>)}</div>
    <div className="plot" dir="ltr" onPointerLeave={()=>setHover(null)} onBlur={()=>setHover(null)}>
      {[0,1,2,3,4].map(n=><div key={n} className="grid-line" style={{bottom:n*25+'%'}}><span>{n*max/4}</span></div>)}
      <svg viewBox="0 0 550 172" preserveAspectRatio="none" aria-hidden="true">
        {data.map(({counts,color},i)=>{
          const path=curve(counts,max,172,550)
          return <g key={color}>
            <defs><linearGradient id={id+i} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity=".16"/><stop offset="100%" stopColor={color} stopOpacity=".005"/>
            </linearGradient></defs>
            <path d={path+' L550 172 H0Z'} fill={'url(#'+id+i+')'}/>
            <path d={path} stroke={color} fill="none" strokeWidth="2.7" vectorEffect="non-scaling-stroke"/>
          </g>
        })}
      </svg>
      {dates.map((d,i)=><button className="plot-day" key={d} style={{left:x(i),width:100/(range-1)+'%'}}
        onFocus={()=>setHover(i)} onPointerEnter={()=>setHover(i)} onClick={()=>setHover(i)}
        aria-label={day(d)+'، جديدة '+data[0].counts[i]+'، مسلّمة '+data[1].counts[i]}>
        {(range===7 || i%Math.ceil(range/7)===0)&&<span>{range===7?weekday.format(new Date(d)):d.slice(-2)+'/'+d.slice(5,7)}</span>}
      </button>)}
      {hover!==null&&dates[hover]&&<div className="point-info" style={{left:x(hover)}}>
        <div dir="rtl" style={{transform:hover<range*.25?'none':hover>range*.7?'translateX(-100%)':'translateX(-50%)'}}>
          <strong>{day(dates[hover])}</strong>{data.map(s=><span key={s.label}>{s.label} <b>{s.counts[hover]}</b></span>)}
        </div>
        {data.map(s=><i key={s.color} style={{backgroundColor:s.color,bottom:(s.counts[hover]/max*100)+'%'}}/>)}
      </div>}
    </div>
  </section>
}

function Progress({shipments,list}:Pick<Props,'shipments'|'list'>) {
  const values=active.map(([key])=>shipments.filter(s=>s.status===key).length)
  const total=values.reduce((a,b)=>a+b,0)
  return <section className="card breakdown">
    <h2>الشحنات النشطة</h2>
    <div className="breakdown-data">
      <div className="ring">
        <svg viewBox="0 0 120 120" fill="none" strokeWidth="13">
          {!total && <circle cx="60" cy="60" r="52" stroke="#edf1f7"/>}
          {total>0&&active.map(([key,color],i)=>{
            const start=values.slice(0,i).reduce((a,b)=>a+b,0)*100/total
            const size=values[i]*100/total
            const gap=size===100?0:Math.min(1.15,size*.15)
            return <circle key={key} cx="60" cy="60" r="52" pathLength="100" stroke={color} transform="rotate(-90 60 60)"
              strokeDasharray={(size-gap)+' '+(100-size+gap)} strokeDashoffset={-start}><title>{statuses[key]+' · '+values[i]}</title></circle>
          })}
        </svg>
        <div><strong>{total}</strong>شحنة</div>
      </div>
      <div className="ring-key">
        {active.map(([key,color],i)=><button key={key} onClick={()=>list(key)}><i style={{backgroundColor:color}}/>{statuses[key]}<b>{values[i]}</b></button>)}
      </div>
    </div>
  </section>
}

export function Dashboard({shipments,open,list}:Props){
  return <div className="overview">
    <Totals shipments={shipments} list={list}/>
    <div className="dash-charts"><Chart shipments={shipments}/><Progress shipments={shipments} list={list}/></div>
    <section className="card latest">
      <div className="dash-title"><h2>أحدث الشحنات</h2><button onClick={()=>list()}>عرض الكل <ArrowLeft size={16}/></button></div>
      {!shipments.length?<Empty text="لا توجد شحنات بعد"/>:
        <div className="table-wrap"><table>
          <thead><tr><th>رقم الشحنة</th><th>المستلم</th><th>الوجهة</th><th>المندوب</th><th>موعد التسليم</th><th>الحالة</th><th/></tr></thead>
          <tbody>{shipments.slice(0,6).map(s=><tr key={s.id} onClick={()=>open(s.id)}>
            <td><button dir="ltr">{s.code}</button></td><td>{s.recipient}</td><td>{s.destination}</td>
            <td>{s.driver_name||'غير مسندة'}</td><td>{day(s.due_date)}</td><td><Badge status={s.status}/></td><td><ChevronLeft size={16}/></td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </div>
}
