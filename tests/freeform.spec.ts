import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function create(host: Page) {
  await host.goto('/#freeform')
  await expect(button(host, 'Free-form')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(host, 'Blank')).toHaveAttribute('aria-pressed', 'true')
  await host.getByLabel('Session title').fill('Class ideas')
  await host.getByLabel('Your name').fill('Alex')
  await button(host, 'Start session').click()
  await expect(button(host, 'Add the first note')).toBeVisible()
  return host.locator('.code-button span').innerText()
}

test('phone authors can draw, sign, and drag a free-form note beyond the screen', async ({ page: host, browser }) => {
  const code = await create(host)
  const phone = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  try {
    await phone.goto('/#join=' + code)
    await phone.getByLabel('Your name').fill('Kai')
    await button(phone, 'Join session').tap()
    await button(phone, 'New note').tap()
    await expect(phone.getByRole('combobox')).toHaveCount(0)
    await phone.getByLabel('Your note').fill('Visit the planetarium')
    for (const name of ['green', 'serif', 'Violet ink', 'lines', 'pin', 'Customize my badge',
      'Fox badge', 'Berry badge color', 'Done', 'Draw a sticker', 'Blue pen']) await button(phone, name).tap()
    const pad = phone.getByRole('img', { name: 'Draw your sticker' })
    await pad.tap()
    await button(phone, 'Done').tap()
    await button(phone, 'Post note').tap()
    const card = phone.locator('.free-sticky')
    const received = host.locator('.free-sticky')
    await expect(received.locator('.author-name')).toHaveText('Kai')
    await expect(received.locator('.author-icon')).toHaveText('🦊')
    await expect(received.locator('.doodle circle')).toHaveAttribute('fill', '#2468d7')
    await expect(received.locator('.note-paper')).toHaveAttribute('data-font', 'serif')
    await expect(received.locator('.message')).toHaveCSS('color', 'rgb(73, 33, 137)')
    await expect(received).toHaveClass(/green/)

    // Use real touch events, including holding at the right edge without further motion.
    const touch = await phone.context().newCDPSession(phone)
    const start = (await card.boundingBox())!
    const before = await card.evaluate(el => parseFloat(el.style.left))
    const y = start.y + 44
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 370, y }] })
    await expect.poll(() => card.evaluate(el => parseFloat(el.style.left))).toBeGreaterThan(before + 300)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(card).not.toHaveClass(/dragging/)
    await expect(phone.getByRole('dialog')).toHaveCount(0)
    const left = await card.evaluate(el => el.style.left)
    await expect.poll(() => received.evaluate(el => el.style.left)).toBe(left)
    await phone.reload()
    await expect(card).toBeVisible()
    expect(await card.evaluate(el => el.style.left)).toBe(left)
    await card.tap()
    await button(phone, 'Edit note').tap()
    await expect(button(phone, 'Draw a sticker')).toHaveAttribute('aria-pressed', 'true')
    await button(phone, 'Close').tap()
    await button(phone, 'New note').tap()
    for (const name of ['green', 'serif', 'Violet ink', 'lines', 'pin', 'No sticker']) {
      await expect(button(phone, name)).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(phone.locator('.note-editor .author-icon')).toHaveText('🦊')
    await button(phone, 'Close').tap()

    await button(host, 'Board theme').click()
    await button(host, 'Sailing').click()
    await button(host, 'Apply to everyone').click()
    await expect(phone.locator('.free-backdrop.voyage')).toBeVisible()
    await expect(phone.locator('[data-section]')).toHaveCount(0)
    const frame = host.locator('.board-frame')
    await frame.dblclick({ position: { x: 100, y: 120 } })
    await host.getByLabel('Your note').fill('A second idea')
    await button(host, 'Post note').click()
    const second = phone.locator('.free-sticky').filter({ hasText: 'A second idea' })
    await expect(second).toHaveAttribute('data-movable', 'false')
    await button(phone, 'List view').tap()
    await expect(phone.locator('.list-contents .sticky')).toHaveCount(2)
  } finally {
    await phone.close()
  }
})

test('TV fits 16 contributors, with a scannable join panel that can be hidden', async ({ page, request }) => {
  await page.setViewportSize({ width: 1920, height: 1080 })
  const code = await create(page)
  await page.keyboard.press('f')
  const qr = page.getByRole('img', { name: 'Scan to join the session' })
  await expect(qr).toBeVisible()
  await expect(page.locator('.qr-card b')).toHaveText(code)
  // Chrome can decline native fullscreen when headless. The fallback also
  // fills the viewport and retains access to all the display controls.
  await expect(page.locator('.presenting')).toHaveCSS('height', '1080px')
  async function send(action: string, payload: object) {
    const response = await request.post('/api/board', { data: { action, payload: { code, clientVersion: 2, ...payload } } })
    expect(response.ok()).toBeTruthy()
    return response.json()
  }
  const guests = await Promise.all(Array.from({ length: 16 }, (_, n) => send('join', { name: 'Guest ' + n })))
  for (let round = 1; round <= 3; round++) {
    await Promise.all(guests.map(({ token, board }) => send('add', {
      token, boardId: board.focusBoardId, id: randomUUID(), message: 'Idea ' + round, color: 'blue',
    })))
  }
  const cards = page.locator('.free-sticky')
  await expect(cards).toHaveCount(48)
  await expect(page.locator('.presenting')).toHaveAttribute('data-controls', 'idle')
  await expect(qr).toBeVisible()
  const board = page.locator('.board-frame')
  const checkFit = async () => expect.poll(() => board.evaluate(el => {
    const frame = el.getBoundingClientRect()
    const rects = [...el.querySelectorAll('.free-sticky')].map(note => note.getBoundingClientRect())
    return rects.every((r, i) => r.left >= frame.left && r.right <= frame.right &&
      r.top >= frame.top && r.bottom <= frame.bottom && rects.slice(i + 1).every(other =>
        r.right <= other.left || other.right <= r.left || r.bottom <= other.top || other.bottom <= r.top))
  })).toBeTruthy()
  await checkFit()
  expect((await board.boundingBox())!.width).toBeLessThan(1920)
  await button(page, 'Hide QR code').click()
  await expect(qr).toHaveCount(0)
  await expect(board).toHaveCSS('width', '1920px')
  await expect(board).toHaveCSS('height', '1080px')
  await checkFit()
  await button(page, 'Show QR code').click()
  await expect(qr).toBeVisible()
  await page.keyboard.press('f')
  await expect(button(page, 'Present')).toBeVisible()
})
