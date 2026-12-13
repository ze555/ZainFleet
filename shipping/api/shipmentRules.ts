import { z } from 'zod'
import { actions } from '../actionRules'
import { fail } from './db'

const short = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}]+$/u)
const text = z.string().trim().max(500).regex(/^[^\0]*$/u)
const phone = z.string().trim().max(30)
  .transform(value => value.replace(/[ ()-]/g, '')
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)))
  .pipe(z.string().regex(/^\+?\d{7,15}$/))
const identifier = z.number().int().positive().max(2147483647)
const amount = z.number().min(0).max(9999999).multipleOf(0.001)
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tripoli' })

export const shipmentInput = z.object({
  sender: short, sender_phone: phone, recipient: short, recipient_phone: phone,
  origin: short, destination: short, address: text.min(1), description: text.min(1),
  weight: amount.min(0.001).max(99999.999), pieces: z.number().int().min(1).max(9999),
  cod: amount, fee: amount, due_date: z.iso.date().refine(day => day >= localDate.format()),
  customer_id: identifier.nullable().default(null), notes: text.default(''),
}).strict()

export const positionInput = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000),
}).strict()

export function idFrom(value: unknown) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value) || !identifier.safeParse(Number(value)).success) {
    fail(400, 'معرّف الشحنة غير صالح')
  }
  return Number(value)
}

export function trackingCode(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9-]{6,48}$/.test(value)) {
    fail(404, 'لم يتم العثور على الشحنة')
  }
  return value.toUpperCase()
}

export const actionInput = z.object({
  action: z.enum(actions),
  note: text.default(''), driver_id: identifier.optional(), vehicle_id: identifier.optional(),
}).strict()
export type ActionInput = z.infer<typeof actionInput>
