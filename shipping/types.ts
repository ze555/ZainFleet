export const roles = {
  admin: "مدير النظام", manager: "مدير الشحنات", warehouse: "أمين المستودع",
  driver: "مندوب التوصيل", finance: "المحاسب", customer: "العميل",
}
export type Role = keyof typeof roles
export const statuses = {
  created: "جديدة", received: "في المستودع", assigned: "مسندة",
  in_transit: "قيد التوصيل", arrived: "بانتظار الاستلام", delivered: "تم التسليم",
  failed: "تعذّر التسليم", returned: "مرتجعة", cancelled: "ملغاة",
}
export type Status = keyof typeof statuses
export interface User {
  id: number; username: string; name: string; role: Role; phone: string; active: boolean
}
export interface Vehicle {
  id: number; plate: string; model: string; active: boolean
}
export interface Location {
  lat: number; lng: number; accuracy: number; updated_at: string
}
export interface NewShipment {
  sender: string; sender_phone: string; recipient: string; recipient_phone: string
  origin: string; destination: string; address: string; description: string
  weight: number; pieces: number; cod: number; fee: number; due_date: string
  customer_id: number | null; notes: string
}
export interface Shipment extends NewShipment {
  id: number; code: string; status: Status; created_at: string; updated_at: string
  driver_id: number | null; driver_name: string | null; vehicle_id: number | null; plate: string | null
  delivered_at: string | null; settled_at: string | null; collected_at: string | null
}
export interface ShipmentEvent {
  id: number; status: Status; actor: string; note: string; created_at: string
}
export interface Detail extends Shipment {
  events: ShipmentEvent[]; location: Location | null
}
export interface Tracking {
  code: string; origin: string; destination: string; due_date: string; status: Status
  driver_name: string | null; plate: string | null; location: Location | null
  cod: number; collected_at: string | null; delivered_at: string | null
  events: Pick<ShipmentEvent,'status'|'created_at'>[]
}
export interface Directory { users: User[]; vehicles: Vehicle[] }
export interface Audit { id: number; actor: string; action: string; created_at: string }
