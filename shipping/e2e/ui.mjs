import { verifyLifecycle } from './lifecycle.mjs'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'

const port = 3179
const base = 'http://127.0.0.1:' + port
const app = spawn(process.execPath, ['--import','tsx','shipping/server.ts','--dev','--demo'],{
  env:{...process.env,NODE_ENV:'development',PORT:String(port),DATABASE_URL:'',APP_ORIGIN:''},
  stdio:['ignore','pipe','inherit']
})
let browser
try {
  await Promise.race([
    new Promise(resolve=>app.stdout.on('data',s=>{ if(String(s).includes('listening')) resolve() })),
    once(app,'exit').then(()=>{throw Error('Demo server exited')})
  ])
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  const page = await browser.newPage({locale:'ar-LY'})
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  page.on('console', msg=>{ if(msg.type()==='warning') console.log(msg.text().slice(0,150)) })
  page.setDefaultTimeout(12000)
  async function check(name, width=1440, height=930) {
    await page.setViewportSize({width,height})
    await page.mouse.move(1,1)
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(220)
    const overflow=await page.evaluate(()=>document.body.scrollWidth-innerWidth)
    assert.equal(overflow,0,'horizontal overflow on '+name+' at '+width)
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+name+'-'+width+'.png'})
    console.log(name,width)
  }
  const button = name => page.getByRole('button',{name,exact:true})
  await page.goto(base)
  await button('تسجيل الدخول').waitFor()
  await check('login')
  await check('login',390,844)
  await button('مدير النظام').click()
  await button('تسجيل الدخول').click()
  await page.waitForSelector('.kpis')
  for(const width of [1440,1280,1040,810,390,320]) await check('dashboard',width,width>810?930:844)
  await page.setViewportSize({width:1440,height:930})
  await button('إضافة شحنة').click()
  await page.locator('dialog').waitFor()
  await check('create')
  await page.keyboard.press('Escape')
  await verifyLifecycle(page,base)
  for(const [hash,label] of [['shipments','الشحنات'],['payments','التحصيل والتسوية'],['reports','التقارير والتحليلات'],['admin','المستخدمون'],['vehicles','المركبات'],['profile','حسابي'],['fleet','خريطة التوصيل']]) {
    await page.goto(base+'/#'+hash,{waitUntil:'commit'})
    await page.getByRole('heading',{level:1,name:label}).waitFor()
    await check(hash)
    await check(hash,390,844)
  }
  await page.goto(base+'/track/ZS-DEMO-2026',{waitUntil:'domcontentloaded'})
  await page.getByText('ZS-DEMO-2026',{exact:true}).first().waitFor()
  await check('tracking',390,844)
  await check('tracking')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  app.kill('SIGTERM')
}
