// Outbound alert delivery: generic webhook, Telegram bot and an HTTP SMS gateway.
// No extra dependencies: uses the global fetch in Node 18+.

import net from 'node:net';
import type { NotificationSettings, SafetySeverity } from './types.ts';

const SEVERITY_RANK: Record<SafetySeverity, number> = { info: 0, warning: 1, critical: 2 };

export function severityAtLeast(severity: SafetySeverity, min: SafetySeverity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[min];
}

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (net.isIPv4(h)) {
    const [a, b] = h.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(h)) return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h === '::';
  return false;
}

/** Only public HTTPS endpoints are allowed, to prevent the server being used to reach internal services. */
export function validateOutboundUrl(value: string): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'رابط غير صالح';
  }
  if (url.protocol !== 'https:') return 'يجب أن يبدأ الرابط بـ https://';
  if (isPrivateHost(url.hostname)) return 'لا يسمح بعناوين الشبكة الداخلية';
  return null;
}

export interface OutboundAlert {
  severity: SafetySeverity;
  title: string;
  vehicle: string;
  imei: string;
  occurredAt: string;
  latitude: number | null;
  longitude: number | null;
  speedKmh: number | null;
  details: Record<string, unknown>;
}

export function formatAlertText(a: OutboundAlert): string {
  const sev = a.severity === 'critical' ? '🚨 حرج' : a.severity === 'warning' ? '⚠️ تحذير' : 'ℹ️ معلومة';
  const time = new Date(a.occurredAt).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli' });
  const lines = [`${sev} | ${a.title}`, `المركبة: ${a.vehicle} (${a.imei})`, `الوقت: ${time}`];
  if (a.speedKmh !== null) lines.push(`السرعة: ${Math.round(a.speedKmh)} كم/س`);
  if (a.latitude !== null && a.longitude !== null) lines.push(`الموقع: https://maps.google.com/?q=${a.latitude.toFixed(6)},${a.longitude.toFixed(6)}`);
  return lines.join('\n');
}

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Sends to every configured channel; returns per-channel results instead of throwing. */
export async function sendAlert(settings: NotificationSettings, alert: OutboundAlert): Promise<Record<string, string>> {
  const results: Record<string, string> = {};
  const text = formatAlertText(alert);
  const tasks: Promise<void>[] = [];
  const run = (name: string, fn: () => Promise<void>) =>
    tasks.push(fn().then(() => { results[name] = 'ok'; }, (e: unknown) => { results[name] = String(e instanceof Error ? e.message : e); }));

  if (settings.webhookUrl && !validateOutboundUrl(settings.webhookUrl)) {
    run('webhook', () => post(settings.webhookUrl, { ...alert, text }));
  }
  if (settings.telegramBotToken && settings.telegramChatId && /^[0-9]+:[A-Za-z0-9_-]+$/.test(settings.telegramBotToken)) {
    run('telegram', () => post(`https://api.telegram.org/bot${settings.telegramBotToken}/sendMessage`, { chat_id: settings.telegramChatId, text, disable_web_page_preview: true }));
  }
  const recipients = settings.smsRecipients.split(/[,\s]+/).filter(r => /^\+?[0-9]{6,15}$/.test(r));
  if (settings.smsGatewayUrl && recipients.length && !validateOutboundUrl(settings.smsGatewayUrl)) {
    run('sms', () => post(settings.smsGatewayUrl, { to: recipients, message: text }));
  }
  await Promise.all(tasks);
  return results;
}
