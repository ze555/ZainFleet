import { Field, Input, Select, Toggle } from './ui';

export type FieldDef =
  | { k: string; label: string; type?: 'text' | 'number' | 'date' | 'email'; dir?: 'ltr'; span?: number; hint?: string; required?: boolean }
  | { k: string; label: string; type: 'select'; options: [string | number, string][]; span?: number; hint?: string; required?: boolean }
  | { k: string; label: string; type: 'toggle'; span?: number; hint?: string; required?: boolean };

/** Compact declarative form used by the settings-style CRUD screens. */
export default function FormGrid({ fields, value, onChange, cols = 2 }: { fields: FieldDef[]; value: Record<string, any>; onChange: (k: string, v: any) => void; cols?: 2 | 3 }) {
  return (
    <div className={cols === 3 ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
      {fields.map((f) => {
        const span = f.span ? { gridColumn: `span ${f.span} / span ${f.span}` } : undefined;
        if (f.type === 'toggle') return <div key={f.k} style={span} className="sm:col-span-full"><Toggle checked={!!value[f.k]} onChange={(v) => onChange(f.k, v)} label={f.label} hint={f.hint} /></div>;
        return (
          <Field key={f.k} label={f.label} hint={f.hint} required={f.required} className={f.span ? 'sm:col-span-full' : undefined}>
            {f.type === 'select' ? (
              <Select value={value[f.k] ?? ''} onChange={(e) => onChange(f.k, e.target.value)}>
                {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            ) : (
              <Input type={f.type || 'text'} dir={'dir' in f ? f.dir : undefined} value={value[f.k] ?? ''} onChange={(e) => onChange(f.k, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
            )}
          </Field>
        );
      })}
    </div>
  );
}
