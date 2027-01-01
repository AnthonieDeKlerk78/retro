import { expect, test, type Page, type Locator } from '@playwright/test'
import { landmarks } from '../src/voyage'

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })

test('one scene holds five distinct prompts, shared with a mobile guest', async ({ page, browser }) => {
  await page.goto('/#voyage')
  await expect(button(page, 'Sailing retro')).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Your name').fill('Alex')
  for (const { name, question } of landmarks) {
    await expect(page.getByLabel(name + ' question')).toHaveValue(question)
  }
  await button(page, 'Start session').click()
  await expect(page.locator('.sail-map [data-section]')).toHaveCount(5)
  const code = await page.locator('.code-button span').innerText()
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await phone.goto('/#join=' + code + '&theme=voyage')
    await expect(phone.getByRole('heading', { name: 'Sailing retro' })).toBeVisible()
    await phone.getByLabel('Your name').fill('Sam')
    await button(phone, 'Join session').tap()
    await expect(page.locator('.live-initials span')).toHaveAttribute('title', 'Sam')
    await expect(phone.locator('.room-top, .live-initials, .tools, .sail-focus, .sail-add, nav')).toHaveCount(0)
    await expect(phone.locator('.lucide-plus')).toHaveCount(1)
    const map = phone.locator('[data-surface="fixed"] [data-pointer-map]')
    await expect(map).toBeVisible()
    const initial = (await map.boundingBox())!
    expect(initial.height).toBeCloseTo(844, 0)
    expect(initial.width).toBeGreaterThan(390)
    const touch = await phone.context().newCDPSession(phone)
    const pinch = (distance: number) => [{ x: 195 - distance, y: 422 }, { x: 195 + distance, y: 422 }]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pinch(80) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pinch(126) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => (await map.boundingBox())!.width).toBeGreaterThan(initial.width * 1.25)
    await phone.reload()

    // A portrait phone can see only a slice of the full-height map at a time.
    async function selectLandmark(i: number) {
      const question = map.locator('[data-section="' + i + '"] .sail-question')
      await expect(question).toBeVisible()
      for (let step = 0; step < 5; step++) {
        const { x, width } = (await question.boundingBox())!
        const dx = Math.max(-300, Math.min(300, 195 - x - width / 2))
        if (Math.abs(dx) < 10) break
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195 - dx / 2, y: 170 }] })
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 + dx / 2, y: 170 }] })
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await expect(question).toBeInViewport({ ratio: .98 })
      await question.tap()
      await expect(question).toHaveAttribute('aria-pressed', 'true')
    }

    for (const [i, { name, title }] of landmarks.entries()) {
      await selectLandmark(i)
      if (!i) await expect(page.locator('.live-pointer span')).toHaveText('Sam')
      await button(phone, 'New note').tap()
      const dialog = phone.getByRole('dialog')
      await expect(dialog.getByRole('combobox')).toHaveValue(String(i))
      await expect(dialog.locator('option:checked')).toHaveText(title)
      await dialog.getByLabel('Your note').fill('My idea for ' + name)
      await button(dialog, 'Post note').tap()
      await expect(dialog).toHaveCount(0)
    }
    for (const [i, { name }] of landmarks.entries()) {
      const area = page.locator('.sail-map [data-section="' + i + '"]')
      await expect(area.locator('.sticky')).toContainText('My idea for ' + name)
      await expect(area.locator('.sticky')).toBeInViewport({ ratio: .98 })
    }

    await button(page, 'Add note to Storm').click()
    await expect(page.getByRole('combobox')).toHaveValue('3')
    await page.getByLabel('Your note').fill('Too little time')
    await button(page, 'Post note').click()
    await button(page, 'Show all Storm notes').click()
    await expect(page.locator('.sail-focus .pin-card')).toHaveCount(2)
    await button(page, 'Full map').click()
    await button(page, 'Zoom in').click()
    await expect(button(page, 'Reset zoom')).toHaveText('120%')
    await button(page, 'Reset zoom').click()
    await phone.reload()
    await selectLandmark(3)
    const stormNotes = phone.locator('.spot-storm .sail-spread .sticky')
    await expect(stormNotes).toHaveCount(2)
    await stormNotes.filter({ hasText: 'My idea for Storm' }).tap()
    await button(phone, 'Edit note').tap()
    await phone.getByLabel('Your note').fill('My updated idea')
    await button(phone, 'Save changes').tap()
    await expect(stormNotes.filter({ hasText: 'My updated idea' })).toHaveCount(1)

    // A busy landmark stays on the map and still reaches its oldest note.
    for (let i = 0; i < 5; i++) {
      await button(page, 'Add note to Storm').click()
      await page.getByLabel('Your note').fill('Another risk ' + i)
      await button(page, 'Post note').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await button(phone, 'Older notes').tap()
    await expect(stormNotes).toHaveCount(1)
    await expect(stormNotes).toContainText('My updated idea')

    await button(page, 'Add image').click()
    const upload = page.getByRole('dialog')
    await upload.locator('input[type=file]').setInputFiles('public/themes/meadow.webp')
    await upload.getByLabel('Image description').fill('Postcard')
    await button(upload, 'Add image').click()
    await phone.setViewportSize({ width: 844, height: 390 })
    await expect.poll(async () => (await map.boundingBox())!.width).toBeCloseTo(844, 0)
    await expect(phone.locator('.spot-island .sail-question')).toBeInViewport({ ratio: .98 })
    await button(phone, 'Open image Postcard').tap()
    await expect(phone.getByRole('dialog', { name: 'Postcard' })).toBeVisible()
    await button(phone, 'Close').tap()
    await button(page, 'Present').click()
    await expect(page.locator('.sail-map')).toBeVisible()
    await expect(button(page, 'Add note to Sun')).toHaveCount(0)
    await button(page, 'Exit presentation').click()
    await button(page, 'Session menu').click()
    await button(page, 'End session').click()
    await button(page, 'End session').click()
    await expect(phone.getByRole('status')).toContainText('ended or expired')
  } finally {
    await phone.close()
  }
})

test('choosing a map preserves the regular draft and a new sailing board has editable prompts', async ({ page }) => {
  await page.goto('/#create')
  await page.getByLabel('Session title').fill('Trip feedback')
  await page.getByLabel('Your name').fill('Host')
  await page.getByLabel('Section 1', { exact: true }).fill('The best bit')
  await button(page, 'Sailing retro').click()
  await page.getByLabel('Island question').fill('What do you value?')
  await button(page, 'Fixed sections').click()
  await expect(page.getByLabel('Section 1', { exact: true })).toHaveValue('The best bit')
  await button(page, 'Start session').click()
  await button(page, 'New board').click()
  await page.getByLabel('Board name').fill('Voyage')
  await button(page, 'Sailing retro').click()
  await page.getByLabel('Anchor question').fill('What slows us down?')
  await button(page, 'Create board').click()
  await expect(page.locator('.spot-anchor')).toContainText('What slows us down?')
  await button(page, 'Board 1').click()
  await expect(page.getByRole('heading', { name: 'The best bit' })).toBeVisible()
  await button(page, 'Voyage').click()
  await expect(page.locator('.sail-map')).toBeVisible()
  await button(page, 'Board theme').click()
  await button(page, 'Ocean').click()
  await button(page, 'Apply to everyone').click()
  await expect(page.locator('.fixed-stage.ocean')).toBeVisible()
  await button(page, 'Board theme').click()
  await button(page, 'Sailing retro').click()
  await button(page, 'Apply to everyone').click()
  await expect(page.locator('.spot-anchor')).toContainText('What slows us down?')
})
