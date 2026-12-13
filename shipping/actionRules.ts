import type { Role, Status } from './types'

export const actions = ['receive', 'assign', 'start', 'arrive', 'fail', 'return', 'cancel', 'collect', 'settle', 'reset_pin'] as const
export type Action = typeof actions[number]
type Rule = { roles: Role[]; from: Status[]; next?: Status; label: string; reason?: boolean }
const managers: Role[] = ['admin', 'manager']
const dispatch: Role[] = [...managers, 'driver']
const warehouse: Role[] = [...managers, 'warehouse']

// Delivery itself is never a staff action. Only the recipient's PIN can close a shipment.
export const rules: Record<Action, Rule> = {
  receive: { roles: warehouse, from: ['created', 'failed'], next: 'received', label: 'استلام في المستودع' },
  assign: { roles: managers, from: ['received', 'assigned'], next: 'assigned', label: 'إسناد الشحنة' },
  start: { roles: dispatch, from: ['assigned'], next: 'in_transit', label: 'بدء التوصيل' },
  arrive: { roles: dispatch, from: ['in_transit'], next: 'arrived', label: 'الوصول إلى المستلم' },
  fail: { roles: dispatch, from: ['in_transit', 'arrived'], next: 'failed', label: 'تعذّر التسليم', reason: true },
  return: { roles: warehouse, from: ['received', 'failed'], next: 'returned', label: 'إرجاع الشحنة', reason: true },
  cancel: { roles: managers, from: ['created'], next: 'cancelled', label: 'إلغاء الشحنة', reason: true },
  collect: { roles: dispatch, from: ['arrived'], label: 'تحصيل المبلغ' },
  settle: { roles: ['admin', 'finance'], from: ['delivered'], label: 'تسوية المبلغ' },
  reset_pin: { roles: managers, from: ['created', 'received', 'assigned', 'in_transit', 'arrived', 'failed'], label: 'تجديد رمز الاستلام' },
}
