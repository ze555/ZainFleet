import type { Response } from 'express';
import type { Role } from '../../shared/domain.js';

/** Server-Sent-Events hub — pushes live updates to connected dashboards. */
interface Client {
  id: number;
  res: Response;
  userId: number;
  role: Role;
  merchantId: number | null;
}

const clients = new Map<number, Client>();
let seq = 0;

export function addClient(res: Response, user: { id: number; role: Role; merchant_id: number | null }) {
  const id = ++seq;
  clients.set(id, { id, res, userId: user.id, role: user.role, merchantId: user.merchant_id });
  return () => clients.delete(id);
}

export interface Audience {
  staff?: boolean; // all staff roles
  roles?: Role[];
  userIds?: number[];
  merchantId?: number | null;
}

export function publish(event: string, data: unknown, audience: Audience = { staff: true }) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients.values()) {
    const isStaff = c.role !== 'driver' && c.role !== 'merchant';
    const match =
      (audience.staff && isStaff) ||
      (audience.roles && audience.roles.includes(c.role)) ||
      (audience.userIds && audience.userIds.includes(c.userId)) ||
      (audience.merchantId && c.merchantId === audience.merchantId);
    if (match) {
      try {
        c.res.write(payload);
      } catch {
        clients.delete(c.id);
      }
    }
  }
}

setInterval(() => {
  for (const c of clients.values()) {
    try {
      c.res.write(`: ping\n\n`);
    } catch {
      clients.delete(c.id);
    }
  }
}, 25_000).unref();

export const connectedClients = () => clients.size;
