import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import {rateLimit} from 'express-rate-limit'
import {ZodError} from 'zod'
import {db, HttpError, route} from './api/db'
import {initialize} from './api/setup'
import {auth, registerAccounts} from './api/accounts'
import {registerShipments} from './api/shipments'

function limit(max: number, windowMs: number) {
  return rateLimit({windowMs, limit:max, standardHeaders:'draft-7', legacyHeaders:false,
    message:{error:'طلبات كثيرة، يرجى الانتظار قليلًا ثم المحاولة مجددًا'}})
}

export async function createApp() {
  const production = process.env.NODE_ENV === 'production'
  const demo = process.env.DEMO_MODE === 'true'
  const localDemo = !production && process.argv.includes('--demo')
  const origin = process.env.APP_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN && 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN)
  if (production && (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin))
    throw Error('Set APP_ORIGIN to the exact external HTTPS origin, without a trailing slash.')
  if (production && !process.env.DATABASE_URL) throw Error('DATABASE_URL is required')
  const tiles = new URL(process.env.VITE_TILE_URL || 'https://tile.openstreetmap.org')
  if (tiles.protocol !== 'https:' || tiles.hostname.includes('{')) throw Error('Use a fixed HTTPS map host.')
  await initialize(demo)
  const app = express()
  if (production) app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(helmet({
    referrerPolicy:{policy:'strict-origin-when-cross-origin'},
    contentSecurityPolicy: production ? { directives:{
      defaultSrc:["'self'"], scriptSrc:["'self'"], styleSrc:["'self'", "'unsafe-inline'"],
      imgSrc:["'self'",'data:', 'blob:', tiles.origin],
      frameAncestors:["'none'"], formAction:["'self'"], connectSrc:["'self'"],
    }} : false
  }))
  app.use((_req,res,next) => {
    res.setHeader('Permissions-Policy','geolocation=(self), camera=(self), microphone=()')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    next()
  })
  app.get('/health',route(async (_, res) => {
    await db.query('SELECT schema_version FROM installation')
    res.json({status:'ok'})
  }))
  app.use('/api',(req,res,next)=>{
    res.setHeader('Cache-Control','no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const source = req.get('Origin')
      if (req.get('Sec-Fetch-Site') === 'cross-site' || (source && origin && source !== origin)) {
        res.status(403).json({error:'مصدر الطلب غير مسموح'})
        return
      }
      if (!req.is('application/json')) {
        res.status(415).json({error:'صيغة الطلب غير مدعومة'})
        return
      }
    }
    next()
  }, express.json({limit:'24kb'}))
  app.use(['/api/login','/api/profile'],limit(20, 5*60_000))
  app.use('/api/track',limit(90,60_000))
  app.get('/api/config',(_req,res)=>{res.json({demo,localDemo})})
  registerAccounts(app)
  registerShipments(app)
  app.get('/api/fleet',auth('admin','manager'),route(async (_req,res)=>{
    const {rows} = await db.query("SELECT l.* FROM locations l JOIN shipments s ON s.id=l.shipment_id WHERE s.status IN ('in_transit','arrived') AND l.updated_at >= now() - interval '15 minutes'")
    res.json(rows)
  }))
  app.use('/api',(_req,res)=>{res.status(404).json({error:'الطلب غير موجود'})})
  const errors: ErrorRequestHandler = (err,_req,res,_next) => {
    if (err instanceof HttpError) res.status(err.status).json({error:err.message})
    else if (err instanceof ZodError) res.status(400).json({error:'تحقق من البيانات المطلوبة'})
    else if (err.status === 413 || err.status === 400 || err instanceof URIError)
      res.status(err.status === 413 ? 413 : 400).json({error:'بيانات الطلب غير صالحة'})
    else {
      console.error('Request failed', err.name, err.code || '', production ? '' : err.message)
      res.status(500).json({error:'تعذّر تنفيذ الطلب، حاول مجددًا'})
    }
  }
  app.use(errors)
  return app
}
