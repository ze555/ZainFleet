import {useEffect, useRef, type ReactNode} from 'react'
import {LoaderCircle, PackageOpen, X} from 'lucide-react'
import {statuses, type Status} from '../types'

export function Brand() {
  return <span className="brand" dir="ltr"><svg viewBox="0 0 44 44" aria-hidden="true">
    <path fill="#2454ec" d="M20 1.8a4 4 0 0 1 4 0l16.1 9.3a4 4 0 0 1 2 3.5v15a4 4 0 0 1-2 3.5L24 42.2a4 4 0 0 1-4 0L3.9 33a4 4 0 0 1-2-3.5V14.6a4 4 0 0 1 2-3.5z"/>
    <path fill="#719cff" d="m3 12 17-10a4 4 0 0 1 4 0l16.8 10L22 23Z"/>
    <path fill="#143abe" d="M22 23 42 12.8v17a4 4 0 0 1-2 3.3l-16 9.1-2 .5Z"/>
    <path stroke="white" strokeWidth="4.2" strokeLinejoin="round" fill="none" d="m4.5 13 17.5 10 17.5-10-18 18-12-6.7"/>
    <path fill="none" stroke="white" strokeWidth="3.6" d="m12.9 7.6 18.4 10.7"/>
  </svg><span>Zain<span>Ship</span></span></span>
}

export function Badge({status}: {status:Status}) {
  return <span className={'status-badge s-'+status}>{statuses[status]}</span>
}
export function Spinner() {
  return <span className="loading" role="status" aria-label="جارٍ التحميل"><LoaderCircle size={24}/></span>
}
export function Empty({text}: {text:string}) {
  return <div className="empty-state"><PackageOpen size={34} strokeWidth={1.5}/>{text}</div>
}

export function Modal({title,onClose,wide,children}:{title:string,onClose:()=>void,wide?:boolean,children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el = ref.current!
    el.showModal()
    return () => el.close()
  },[])
  return <dialog className={'sheet'+(wide?' wide':'')} ref={ref} onCancel={e=>{e.preventDefault(); onClose()}}
    aria-label={title} onClick={e=>{if(e.target===ref.current) onClose()}}>
    <div className="sheet-content">
      <header className="sheet-title"><h2>{title}</h2><button className="icon-btn" aria-label="إغلاق" type="button" onClick={onClose}><X size={20}/></button></header>
      <div className="sheet-inner">{children}</div>
    </div>
  </dialog>
}
