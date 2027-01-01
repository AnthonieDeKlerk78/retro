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
    for (const name of ['Customize', 'green', 'serif', 'Violet ink', 'lines', 'pin', 'Customize my badge',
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
    await button(phone, 'Customize').tap()
    await expect(button(phone, 'Draw a sticker')).toHaveAttribute('aria-pressed', 'true')
    await button(phone, 'Close').tap()
    await button(phone, 'New note').tap()
    await button(phone, 'Customize').tap()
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
    await expect(button(phone, 'List view')).toHaveCount(0)
    await expect(phone.locator('.free-sticky')).toHaveCount(2)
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

test('optional headings move and hide for everyone without assigning or moving notes', async ({ page: host, browser }) => {
  await host.goto('/#freeform')
  const toggle = host.getByRole('switch', { name: 'Show sections' })
  await expect(toggle).not.toBeChecked()
  await button(host, 'Sailing').click()
  await toggle.click()
  const title = host.getByLabel('Section 1', { exact: true })
  await expect(title).toHaveValue(/Anchor/)
  await title.fill('Things to leave behind')
  await toggle.click()
  await toggle.click()
  await expect(title).toHaveValue('Things to leave behind')
  await host.getByLabel('Session title').fill('Sailing together')
  await host.getByLabel('Your name').fill('Taylor')
  await button(host, 'Start session').click()
  const code = await host.locator('.code-button span').innerText()
  const phone = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
  const position = (p: Page, selector: string) => p.locator(selector).first()
    .evaluate(el => [el.style.left, el.style.top])
  try {
    await phone.goto('/#join=' + code)
    await phone.getByLabel('Your name').fill('Jo')
    await button(phone, 'Join session').tap()
    const headings = phone.locator('.free-guide')
    await expect(headings).toHaveCount(5)
    await expect(phone.locator('[data-section]')).toHaveCount(0)
    await expect(button(phone, 'Hide sections')).toHaveCount(0)
    await headings.nth(2).locator('button').tap()
    await expect(phone.getByRole('dialog').getByText('Things to leave behind')).toBeVisible()
    await button(phone, 'Close').tap()

    // Start with a full-screen backdrop and pan down to post above it.
    await phone.mouse.move(80, 120)
    await phone.mouse.down()
    await phone.mouse.move(80, 450, { steps: 6 })
    await phone.mouse.up()
    await phone.locator('.board-frame').tap({ position: { x: 80, y: 110 } })
    await button(phone, 'Note here').tap()
    await expect(phone.getByRole('combobox')).toHaveCount(0)
    await phone.getByLabel('Your note').fill('Adventure!')
    await button(phone, 'Post note').tap()
    await expect(host.locator('.free-sticky')).toHaveCount(1)
    const sticky = await position(host, '.free-sticky')
    expect(parseFloat(sticky[1]) + 94).toBeLessThan(-450)

    const heading = button(host, 'Move or edit heading 1')
    const before = await position(host, '.free-guide')
    const rect = (await heading.boundingBox())!
    await heading.hover()
    await host.mouse.down()
    await host.mouse.move(rect.x + rect.width / 2 + 82, rect.y + rect.height / 2 - 32, { steps: 6 })
    await host.mouse.up()
    await expect.poll(() => position(phone, '.free-guide')).not.toEqual(before)
    const moved = await position(phone, '.free-guide')
    await button(host, 'Hide sections').click()
    await expect(headings).toHaveCount(0)
    await expect(button(phone, 'Read prompts')).toHaveCount(0)
    expect(await position(phone, '.free-sticky')).toEqual(sticky)
    await host.reload()
    await expect(button(host, 'Show sections')).toBeVisible()
    await button(host, 'Present').click()
    await button(host, 'Show sections').click()
    await expect(headings).toHaveCount(5)
    expect(await position(host, '.free-guide')).toEqual(moved)
    expect(await position(host, '.free-sticky')).toEqual(sticky)
    await host.keyboard.press('f')
    await button(host, 'Board theme').click()
    await expect(toggle).toBeChecked()
    await title.fill('Old habits')
    await button(host, 'Apply to everyone').click()
    await expect(headings.first()).toHaveText('Old habits')
    expect(await position(phone, '.free-sticky')).toEqual(sticky)
  } finally {
    await phone.close()
  }
})

test('phone guests fill the screen, rotate, pinch to read and have just one add control', async ({ page: host, browser }) => {
  const code = await create(host)
  await button(host, 'Board theme').click()
  await button(host, 'Sailing').click()
  await button(host, 'Apply to everyone').click()
  await expect(host.locator('.free-backdrop.voyage')).toBeVisible()
  const phone = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
  try {
    await phone.goto('/#join=' + code)
    await phone.getByLabel('Your name').fill('Kim')
    await button(phone, 'Join session').tap()
    const frame = phone.locator('.board-frame')
    const map = phone.locator('.free-backdrop')
    await expect(map).toBeVisible()
    await expect(phone.locator('.room-top, .tools, .view-options, .board-strip, .zoom-tools')).toHaveCount(0)
    await expect(phone.getByRole('button')).toHaveCount(1)
    await expect(button(phone, 'New note')).toHaveText('')
    for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await phone.setViewportSize(size)
      await expect.poll(() => frame.boundingBox()).toEqual({ x: 0, y: 0, ...size })
      await expect.poll(async () => {
        const r = (await map.boundingBox())!
        return r.x <= .1 && r.y <= .1 && r.x + r.width >= size.width - .1 && r.y + r.height >= size.height - .1
      }).toBeTruthy()
    }
    await button(phone, 'New note').tap()
    await expect(button(phone, 'Shuffle')).toHaveCount(0)
    await phone.getByLabel('Your note').fill('Sail together')
    await button(phone, 'Post note').tap()
    const card = phone.locator('.free-sticky')
    await expect(card).toBeVisible()
    const before = (await card.boundingBox())!
    expect(before.width).toBeLessThan(65)
    const touch = await phone.context().newCDPSession(phone)
    const fingers = (delta: number) => [{ x: 422 - delta, y: 195, id: 0 }, { x: 422 + delta, y: 195, id: 1 }]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(54) })
    for (const d of [70, 110, 165]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(before.width * 2.5)
    await expect(phone.getByRole('dialog')).toHaveCount(0)
    await card.tap()
    await expect(phone.getByRole('dialog')).toContainText('Sail together')
  } finally {
    await phone.close()
  }
})
