import { useState } from 'react';
import { KeyRound, LogOut, Save } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { patch, post, tokenStore } from '../lib/api';
import { ROLES } from '../../shared/domain';
import { Avatar, Button, Card, Field, Input, useAction, useToast } from './ui';

export default function ProfilePanel() {
  const { user, refresh, logout } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm: '' });
  const { run, busy } = useAction();
  const { confirm } = useToast();
  if (!user) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="البيانات الشخصية">
        <div className="mb-5 flex items-center gap-4">
          <Avatar name={user.name} className="size-14 text-lg" />
          <div>
            <p className="font-semibold text-slate-900">{user.name}</p>
            <p className="text-sm text-slate-500">{ROLES[user.role].label}{user.branch_name ? ` • ${user.branch_name}` : ''}{user.merchant_name ? ` • ${user.merchant_name}` : ''}</p>
            <p className="ltr text-right text-xs text-slate-400">{user.email}</p>
          </div>
        </div>
        <div className="space-y-4">
          <Field label="الاسم"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="الجوال"><Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Button icon={<Save className="size-4" />} loading={busy} onClick={async () => { if (await run(() => patch('/auth/profile', { name, phone }), 'تم حفظ البيانات')) refresh(); }}>حفظ</Button>
        </div>
      </Card>
      <Card title="الأمان">
        <div className="space-y-4">
          <Field label="كلمة المرور الحالية"><Input type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></Field>
          <Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل"><Input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
          <Field label="تأكيد كلمة المرور" error={pw.confirm && pw.confirm !== pw.new_password ? 'غير متطابقة' : null}><Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button icon={<KeyRound className="size-4" />} loading={busy} disabled={!pw.current_password || pw.new_password.length < 8 || pw.confirm !== pw.new_password} onClick={async () => {
              const r = await run(() => post('/auth/change-password', { current_password: pw.current_password, new_password: pw.new_password }), 'تم تغيير كلمة المرور');
              if (r?.token) { tokenStore.set(r.token); setPw({ current_password: '', new_password: '', confirm: '' }); }
            }}>تغيير كلمة المرور</Button>
            <Button variant="secondary" icon={<LogOut className="size-4" />} onClick={async () => { if (await confirm({ title: 'تسجيل الخروج من جميع الأجهزة؟', danger: true })) { await run(() => post('/auth/logout-all')); logout(); } }}>الخروج من كل الأجهزة</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
