import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowUpLeft, Eye, EyeOff, History, KeyRound, Pencil, Plus, RefreshCw,
  Search, ShieldCheck, Truck, UsersRound,
} from 'lucide-react'
import { roles, type Audit, type Directory, type Role, type User, type Vehicle } from '../types'
import { api, dateTime, type PageProps } from './client'
import { Empty, Modal, Spinner } from './Shared'
import './admin.css'

const descriptions: Record<Role, string> = {
  admin: 'إدارة جميع العمليات والحسابات والمركبات والتقارير المالية.',
  manager: 'إنشاء الشحنات وإسنادها ومتابعة التوصيل والتحصيل.',
  warehouse: 'استلام الطرود في المستودع وتسجيل المرتجعات.',
  driver: 'متابعة الشحنات المسندة إليه وتحديث الموقع وتسجيل الوصول والتحصيل.',
  finance: 'مراجعة التحصيلات وتسوية مبالغ الدفع عند الاستلام.',
  customer: 'متابعة شحنات حساب العميل فقط.',
}

function readable(error: unknown) {
  return error instanceof Error ? error.message : 'تعذّر إتمام الطلب. حاول مجددًا'
}

function useResource<T>(path: string) {
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    api<T>(path).then(result => { if (active) setData(result) })
      .catch(error => { if (active) setError(readable(error)) })
    return () => { active = false }
  }, [path, revision])
  return { data, error, reload: () => setRevision(r => r + 1) }
}

function Retry({ error, reload }: { error: string; reload: () => void }) {
  return <div className="adm-retry" role="alert">
    <span>{error}</span><button className="btn sm" onClick={reload}><RefreshCw size={15}/> إعادة المحاولة</button>
  </div>
}

function SearchField({ value, onChange, label }: {
  value: string; onChange: (value: string) => void; label: string
}) {
  return <div className="adm-search">
    <Search size={18} aria-hidden/>
    <input type="search" aria-label={label} placeholder={label} value={value}
      onChange={e => onChange(e.target.value)}/>
  </div>
}

function PasswordField({ title, name, optional = false }: {
  title: string; name: string; optional?: boolean
}) {
  const [visible, setVisible] = useState(false)
  const current = name === 'currentPassword'
  return <div className="field">
    <label htmlFor={'adm-' + name}>{title}</label>
    <div className="adm-password">
      <input dir="ltr" id={'adm-' + name} name={name} type={visible ? 'text' : 'password'}
        required={!optional} minLength={current ? undefined : 10} maxLength={128}
        autoComplete={current ? 'current-password' : 'new-password'}/>
      <button type="button" className="icon-btn" onClick={() => setVisible(!visible)}
        aria-pressed={visible} aria-label={visible ? 'إخفاء كلمة المرور' : 'عرض كلمة المرور'}>
        {visible ? <EyeOff size={18}/> : <Eye size={18}/>}
      </button>
    </div>
  </div>
}

function StatusPill({ active, vehicle = false }: { active: boolean; vehicle?: boolean }) {
  return <span className={'adm-state' + (active ? ' active' : '')}>
    {vehicle ? (active ? 'في الخدمة' : 'خارج الخدمة') : (active ? 'نشط' : 'موقوف')}
  </span>
}

function Avatar({ user }: { user: User }) {
  return <span className={'adm-avatar ' + user.role} aria-hidden>
    {user.name.split(' ').slice(0, 2).map(part => part[0]).join(' ')}
  </span>
}

function Editor({ record, self, onClose, onSaved }: {
  record: User | Vehicle; self: boolean; onClose: () => void; onSaved: () => void
}) {
  const isUser = 'username' in record
  const [role, setRole] = useState<Role>(isUser ? record.role : 'driver')
  const [active, setActive] = useState(record.active)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (!values.password) delete values.password
    setSaving(true)
    setError('')
    try {
      const path = isUser ? '/users' : '/vehicles'
      const payload = isUser ? { ...values, role, active } : { ...values, active }
      await api(record.id ? path + '/' + record.id : path, payload)
      onSaved()
    } catch (error) {
      setError(readable(error))
      setSaving(false)
    }
  }
  return <Modal title={(record.id ? 'تعديل ' : 'إضافة ') + (isUser ? 'مستخدم' : 'مركبة')}
    onClose={() => { if (!saving) onClose() }}>
    <form onSubmit={save} className="adm-form">
      {isUser ? <>
        <label className="field">الاسم المعروض
          <input required name="name" defaultValue={record.name} autoComplete="off" minLength={2} maxLength={80}/>
        </label>
        <div className="adm-pair">
          <label className="field">اسم المستخدم
            <input name="username" dir="ltr" defaultValue={record.username} readOnly={!!record.id} required
              maxLength={40} minLength={3} autoCapitalize="none" autoComplete="off" placeholder="driver.01"/>
          </label>
          <label className="field">الهاتف (اختياري)
            <input name="phone" type="tel" dir="ltr" defaultValue={record.phone}
              placeholder="0910000000" autoComplete="off" maxLength={25}/>
          </label>
        </div>
        <label className="field">الدور
          <select value={role} disabled={self} onChange={e => setRole(e.target.value as Role)}>
            {Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <small className="muted">{descriptions[role]}</small>
        {!self && <>
          <PasswordField name="password" title={record.id ? 'إعادة تعيين كلمة المرور (اختياري)' : 'كلمة المرور'}
            optional={!!record.id}/>
          <small className="muted">{record.id
            ? 'اترك الحقل فارغًا للاحتفاظ بكلمة المرور. تعيين كلمة جديدة ينهي جلسات المستخدم.'
            : 'استخدم 10 أحرف على الأقل وسلّمها للمستخدم عبر قناة خاصة.'}</small>
        </>}
      </> : <>
        <label className="field">نوع المركبة وطرازها
          <input name="model" defaultValue={record.model} required minLength={2}
            placeholder="تويوتا هايس" maxLength={80}/>
        </label>
        <label className="field">رقم اللوحة
          <input name="plate" dir="auto" defaultValue={record.plate} required minLength={2}
            placeholder="11-12345" maxLength={24}/>
        </label>
      </>}
      {!self && <label className="adm-toggle">
        <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)}/>
        {isUser ? 'السماح بتسجيل الدخول' : 'المركبة في الخدمة'}
      </label>}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="adm-actions">
        <button className="btn primary" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        <button className="btn" type="button" disabled={saving} onClick={onClose}>إلغاء</button>
      </div>
    </form>
  </Modal>
}

function AuditLog() {
  const { data, error, reload } = useResource<Audit[]>('/audit')
  const [search, setSearch] = useState('')
  const entries = data?.filter(item => (item.actor + ' ' + item.action).toLowerCase().includes(search.toLowerCase().trim()))
  return <>
    <div className="adm-tools">
      <SearchField label="البحث بالمستخدم أو النشاط" value={search} onChange={setSearch}/>
      <span className="muted">آخر 200 عملية</span>
      <button className="btn" onClick={reload}><RefreshCw size={16}/> تحديث</button>
    </div>
    {error ? <Retry error={error} reload={reload}/> : !entries ? <Spinner/> : !entries.length ?
      <Empty text="لا توجد عمليات مطابقة"/> : <div className="adm-log">
        {entries.map(item => <article key={item.id}>
          <History size={18}/><div><b>{item.action}</b><span className="muted">{item.actor}</span></div>
          <time dateTime={item.created_at}>{dateTime(item.created_at)}</time>
        </article>)}
      </div>}
  </>
}

function Users({ user, refresh, notify }: PageProps) {
  const { data, error, reload } = useResource<Directory>('/directory')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [editing, setEditing] = useState<User>()
  const filtered = data?.users.filter(person =>
    (!role || role === person.role) &&
    [person.name, person.username, person.phone].some(field => field.toLowerCase().includes(search.toLowerCase().trim())))
  function saved() {
    setEditing(undefined)
    notify(editing?.id ? 'حُفظت بيانات المستخدم' : 'تم إنشاء حساب المستخدم')
    reload()
    void refresh()
  }
  return <>
    <div className="adm-tools">
      <SearchField label="البحث بالاسم أو الهاتف" value={search} onChange={setSearch}/>
      <select value={role} onChange={e => setRole(e.target.value)} aria-label="تصفية حسب الدور">
        <option value="">جميع الأدوار</option>
        {Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button className="btn primary" onClick={() => setEditing({
        id: 0, name: '', username: '', phone: '', role: 'driver', active: true,
      })}><Plus size={18}/> إضافة مستخدم</button>
    </div>
    {error ? <Retry error={error} reload={reload}/> : !filtered ? <Spinner/> : !filtered.length ?
      <Empty text="لا يوجد مستخدم مطابق"/> : <div className="table-wrap">
        <table className="adm-users">
          <thead><tr><th>المستخدم</th><th>الدور</th><th>الهاتف</th><th>الحالة</th><th>الإجراء</th></tr></thead>
          <tbody>{filtered.map(person => <tr key={person.id}>
            <td><div className="adm-identity"><Avatar user={person}/>
              <div><b>{person.name}</b><span dir="ltr" className="muted">@{person.username}</span></div>
            </div></td>
            <td>{roles[person.role]}</td>
            <td><bdi dir="ltr">{person.phone || '—'}</bdi></td>
            <td><StatusPill active={person.active}/></td>
            <td><button className="btn sm" aria-label={'تعديل ' + person.name} onClick={() => setEditing(person)}>
              <Pencil size={15}/> تعديل</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
    {editing && <Editor record={editing} self={editing.id === user.id} onSaved={saved}
      onClose={() => setEditing(undefined)}/>}
  </>
}

export function Admin(props: PageProps) {
  const [audit, setAudit] = useState(false)
  return <section className="card adm-area">
    <div className="adm-tabs">
      <button aria-pressed={!audit} onClick={() => setAudit(false)}><UsersRound size={18}/> المستخدمون</button>
      <button aria-pressed={audit} onClick={() => setAudit(true)}><History size={18}/> سجل النشاط</button>
    </div>
    {audit ? <AuditLog/> : <Users {...props}/>}
  </section>
}

export function Vehicles({ user, shipments, open, refresh, notify }: PageProps) {
  const { data, error, reload } = useResource<Directory>('/directory')
  const [editing, setEditing] = useState<Vehicle>()
  const [search, setSearch] = useState('')
  const admin = user.role === 'admin'
  const fleet = data?.vehicles.filter(vehicle =>
    [vehicle.plate, vehicle.model].some(field => field.toLowerCase().includes(search.toLowerCase().trim())))
  const active = shipments.filter(s => ['assigned', 'in_transit', 'arrived'].includes(s.status))
  function saved() {
    notify(editing?.id ? 'حُفظت بيانات المركبة' : 'أُضيفت المركبة')
    setEditing(undefined)
    reload()
    void refresh()
  }
  return <>
    <div className="card adm-tools">
      <SearchField label="البحث باللوحة أو الطراز" value={search} onChange={setSearch}/>
      {data && <span className="muted">في الخدمة · {data.vehicles.filter(v => v.active).length}</span>}
      {admin && <button className="btn primary" onClick={() => setEditing({
        id: 0, plate: '', model: '', active: true,
      })}><Plus size={18}/> إضافة مركبة</button>}
    </div>
    {error ? <Retry error={error} reload={reload}/> : !fleet ? <Spinner/> : !fleet.length ?
      <Empty text={search ? 'لا توجد مركبة مطابقة' : 'لم تُضف مركبات حتى الآن'}/> :
      <div className="adm-fleet">
        {fleet.map(vehicle => {
          const tasks = active.filter(s => s.vehicle_id === vehicle.id)
          const drivers = [...new Set(tasks.map(s => s.driver_name).filter(Boolean))]
          return <article key={vehicle.id} className="card adm-vehicle">
            <header>
              <span className="adm-avatar"><Truck size={24}/></span>
              <div><b>{vehicle.model}</b><span className="muted"><bdi>{vehicle.plate}</bdi></span></div>
              {admin && <button className="icon-btn" aria-label={'تعديل المركبة ' + vehicle.plate}
                onClick={() => setEditing(vehicle)}><Pencil size={17}/></button>}
            </header>
            <div className="adm-assignment"><StatusPill vehicle active={vehicle.active}/>
              <span>{drivers.join('، ') || 'دون مندوب'}</span>
            </div>
            {tasks.length ? <details>
              <summary>الشحنات الجارية ({tasks.length})</summary>
              {tasks.map(s => <button key={s.id} onClick={() => open(s.id)}>
                <bdi>{s.code}</bdi><span>{s.destination}</span><ArrowUpLeft size={15}/>
              </button>)}
            </details> : <div className="adm-idle">لا توجد شحنات جارية</div>}
          </article>
        })}
      </div>}
    {editing && <Editor record={editing} self={false} onSaved={saved} onClose={() => setEditing(undefined)}/>}
  </>
}

export function Profile({ user, notify }: PageProps) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const { currentPassword, password, confirmation } = Object.fromEntries(new FormData(form))
    if (password !== confirmation) { setError('تأكيد كلمة المرور غير مطابق'); return }
    setError('')
    setSaving(true)
    try {
      await api('/profile', { currentPassword, password })
      form.reset()
      notify('تغيّرت كلمة المرور وانتهت جلسات الأجهزة الأخرى')
    } catch (error) { setError(readable(error)) }
    finally { setSaving(false) }
  }
  return <section className="adm-profile">
    <article className="card">
      <div className="adm-identity">
        <Avatar user={user}/><div><b>{user.name}</b><span className="muted" dir="ltr">@{user.username}</span></div>
      </div>
      <h3><ShieldCheck size={19}/> {roles[user.role]}</h3>
      <p className="muted">{descriptions[user.role]}</p>
      {user.phone && <p>رقم الهاتف · <bdi dir="ltr">{user.phone}</bdi></p>}
    </article>
    <form className="card adm-form" onSubmit={update}>
      <h3><KeyRound size={19}/> تغيير كلمة المرور</h3>
      <PasswordField title="كلمة المرور الحالية" name="currentPassword"/>
      <PasswordField title="كلمة المرور الجديدة" name="password"/>
      <small className="muted">استخدم 10 أحرف على الأقل. سيُسجّل خروجك من الأجهزة الأخرى.</small>
      <PasswordField title="تأكيد كلمة المرور الجديدة" name="confirmation"/>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="adm-actions"><button className="btn primary" disabled={saving}>
        {saving ? 'جارٍ التحديث…' : 'تحديث كلمة المرور'}
      </button></div>
    </form>
  </section>
}
