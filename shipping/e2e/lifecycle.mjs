import assert from 'node:assert/strict'

// The caller owns the admin session and the ephemeral demo database.
export async function verifyLifecycle(page, base) {
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const field = name => dialog.locator('[name="' + name + '"]')
  async function act(name) {
    await button(name).click()
    await button('تأكيد ' + name).click()
  }

  await button('إضافة شحنة').click()
  const [customer] = await field('customer_id').selectOption({ index: 1 })
  assert.ok(Number(customer) > 0)
  for (const [key, value] of Object.entries({
    recipient: 'مستلم تجريبي', recipient_phone: '٠٩١٠٠٠٠٠٠٠', origin: 'طرابلس', destination: 'الزاوية',
    address: 'جامعة المدينة', description: 'كتب', weight: '3.15', pieces: '2', fee: '10.025',
    cod: '305.125', due_date: '2099-12-12',
  })) await field(key).fill(value)

  const creation = page.waitForResponse(res =>
    res.url() === base + '/api/shipments' && res.request().method() === 'POST')
  await button('إنشاء الشحنة').click()
  const { shipment } = await (await creation).json()
  assert.equal(shipment.customer_id, Number(customer))
  assert.equal(shipment.recipient_phone, '0910000000')
  const code = await dialog.locator('.ops-code').textContent()
  const pin = await dialog.locator('.ops-pin bdi').textContent()
  assert.equal(code, shipment.code)
  assert.match(pin, /^\d{6}$/)
  assert.equal(await dialog.locator('.ops-code').getAttribute('href'), base + '/track/' + code)
  assert.ok(!(await page.locator('.ops-waybill').textContent()).includes('رمز الاستلام'))

  await button('عرض تفاصيل الشحنة').click()
  await act('استلام في المستودع')
  await button('إسناد الشحنة').click()
  await field('driver_id').selectOption({ index: 1 })
  await field('vehicle_id').selectOption({ index: 1 })
  await button('تأكيد إسناد الشحنة').click()
  await act('بدء التوصيل')
  await act('الوصول إلى المستلم')
  await button('تحصيل المبلغ').waitFor()

  // A fresh browser context has no staff cookies. Receipt must stay locked until collection.
  const recipient = await page.context().browser().newPage({ locale: 'ar-LY', viewport: { width: 390, height: 844 } })
  recipient.setDefaultTimeout(12000)
  try {
    await recipient.goto(base + '/track/' + code)
    await recipient.getByText(/سيُتاح تأكيد الاستلام.*305\.125/).waitFor()
    const input = recipient.getByLabel(/رمز الاستلام المكوّن/)
    assert.equal(await input.count(), 0)
    await act('تحصيل المبلغ')
    await dialog.getByText('تم التحصيل', { exact: true }).waitFor()
    await recipient.getByRole('button', { name: 'تحديث', exact: true }).click()
    await input.fill(pin)
    await recipient.getByRole('button', { name: 'أؤكد استلام الشحنة' }).click()
    await recipient.getByText('تم تأكيد استلام شحنتك بنجاح.').waitFor()
    assert.equal(await input.count(), 0)
  } finally {
    await recipient.close()
  }

  // Reopen via the actual tracking number so we also verify persisted recipient confirmation.
  await button('إغلاق').click()
  await page.goto(base + '/#shipments')
  await page.getByRole('searchbox', { name: 'بحث في الشحنات' }).fill(code)
  await button(code).click()
  await act('تسوية المبلغ')
  await dialog.getByText('تمت التسوية', { exact: true }).waitFor()
  assert.equal(await button('تسوية المبلغ').count(), 0)
  await button('إغلاق').click()
  await page.goto(base + '/#dashboard')
  await page.locator('.kpis').waitFor()
  console.log('Shipment lifecycle and recipient confirmation passed')
}
