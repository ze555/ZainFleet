import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { migrate, pool, one } from './lib/db.js';
import { HttpError } from './lib/http.js';
import { initAuthSecret, requireAuth } from './lib/auth.js';
import { authRouter } from './routes/auth.js';
import { shipmentsRouter } from './routes/shipments.js';
import { dispatchRouter } from './routes/dispatch.js';
import { scanRouter } from './routes/scan.js';
import { fleetRouter } from './routes/fleet.js';
import { networkRouter } from './routes/network.js';
import { merchantsRouter } from './routes/merchants.js';
import { pickupsRouter } from './routes/pickups.js';
import { financeRouter } from './routes/finance.js';
import { ticketsRouter } from './routes/tickets.js';
import { reportsRouter } from './routes/reports.js';
import { liveRouter } from './routes/live.js';
import { driverRouter } from './routes/driver.js';
import { portalRouter } from './routes/portal.js';
import { publicRouter } from './routes/public.js';
import { apiV1Router } from './routes/apiV1.js';
import { adminRouter, notificationsRouter } from './routes/admin.js';
import { seedDemo, seedAdminOnly, maybeReseedDemo } from './seed.js';
import { startSimulator } from './services/simulator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 8080);

async function main() {
  await migrate();
  const users = await one<{ n: number }>('SELECT count(*)::int n FROM users');
  if (!users?.n && process.env.SEED_DEMO !== 'false') {
    console.log('[seed] empty database — loading demo data…');
    await seedDemo();
  } else if (!users?.n) {
    await seedAdminOnly();
  } else {
    await maybeReseedDemo();
  }
  await initAuthSecret();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(compression());
  app.use(express.json({ limit: '4mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self)');
    next();
  });

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'db_unavailable' });
    }
  });

  const api = express.Router();
  api.use('/auth', authRouter);
  api.use('/public', publicRouter);
  api.use('/v1', apiV1Router);
  api.use('/live', liveRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/shipments', requireAuth, shipmentsRouter);
  api.use('/dispatch', requireAuth, dispatchRouter);
  api.use('/scan', requireAuth, scanRouter);
  api.use('/fleet', requireAuth, fleetRouter);
  api.use('/network', requireAuth, networkRouter);
  api.use('/merchants', requireAuth, merchantsRouter);
  api.use('/pickups', requireAuth, pickupsRouter);
  api.use('/finance', requireAuth, financeRouter);
  api.use('/tickets', requireAuth, ticketsRouter);
  api.use('/reports', requireAuth, reportsRouter);
  api.use('/driver', requireAuth, driverRouter);
  api.use('/portal', requireAuth, portalRouter);
  api.use('/admin', requireAuth, adminRouter);
  api.use((_req, _res, next) => next(new HttpError(404, 'المسار غير موجود')));
  app.use('/api', api);

  // Error handler (JSON for API)
  app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'حجم الطلب كبير جداً' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'صيغة البيانات غير صحيحة' });
    console.error('[api] unhandled', err);
    res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم' });
  });

  // Front-end
  if (isProd) {
    const dist = path.resolve(__dirname, '..', 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('dist/ not found — run "npm run build" first');
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚚 ZainFleet Express running on http://localhost:${PORT} (${isProd ? 'production' : 'development'})`);
  });

  if (process.env.DEMO_MODE !== 'false') startSimulator();
}

main().catch((e) => {
  console.error('Fatal startup error:', e);
  process.exit(1);
});
