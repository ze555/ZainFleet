import type { Shipment, User } from '../types'

export interface PageProps {
  user: User
  shipments: Shipment[]
  refresh: () => Promise<void>
  open: (id: number) => void
  notify: (message: string) => void
}

export let localDemo = false
export let demo = false
export async function configure() {
  const config = await api<{demo:boolean,localDemo:boolean}>('/config')
  localDemo = config.localDemo
  demo = config.demo
}

export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  }).catch(() => { throw Error('تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت.') })
  const data = await res.json().catch(()=>null)
  if (res.status === 401 && path !== '/login' && path !== '/me' && path !== '/profile')
    window.dispatchEvent(new Event('session-expired'))
  if (!res.ok || !data) throw Error(data?.error || 'تعذّر إتمام العملية. حاول مجددًا.')
  return data as T
}

export const trackUrl = (code:string) => window.location.origin + '/track/' + encodeURIComponent(code)
const timeZone = 'Africa/Tripoli'
const dates = new Intl.DateTimeFormat('ar-LY-u-nu-latn', {timeZone,month:'short', day:'numeric', year:'numeric'})
const times = new Intl.DateTimeFormat('ar-LY-u-nu-latn', {timeZone, hour:'numeric',minute:'2-digit'})
const calendar = new Intl.DateTimeFormat('sv-SE',{timeZone})
export const today = () => calendar.format(new Date())
export const localDay = (iso: string) => calendar.format(new Date(iso))
export const day = (iso: string) => dates.format(new Date(iso))
export const dateTime = (iso:string) => day(iso) + '، ' + times.format(new Date(iso))
const amounts = new Intl.NumberFormat('en-US',{maximumFractionDigits:3})
export const money = (n:number) => amounts.format(n) + ' د.ل'
