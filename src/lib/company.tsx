import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { get } from './api';
import { setCurrency } from './format';

export interface CompanyInfo {
  company: { name: string; name_en: string; tagline: string; phone: string; whatsapp: string; email: string; address: string; currency: string; working_hours: string; vat_pct: number; allow_recipient_confirm: boolean; vat_number?: string; cr_number?: string; website?: string };
  zones: { id: number; name: string; region: string; base_price: number; sla_days: number }[];
  branches: { name: string; city: string; address: string; phone: string; lat: number; lng: number; type: string }[];
  stats: { delivered: number };
  demo: boolean;
}

const Ctx = createContext<{ info: CompanyInfo | null; reload: () => void }>({ info: null, reload: () => {} });

export function CompanyProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<CompanyInfo | null>(null);
  const load = () =>
    get<CompanyInfo>('/public/config')
      .then((d) => {
        setInfo(d);
        setCurrency(d.company.currency);
        document.title = `${d.company.name} | منصة إدارة وتتبع الشحنات`;
      })
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  return <Ctx.Provider value={{ info, reload: load }}>{children}</Ctx.Provider>;
}

export const useCompany = () => useContext(Ctx);
