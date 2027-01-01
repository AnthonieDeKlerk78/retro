import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Board } from '../src/rooms'

function button(scope: Page | Locator, name: string) {
  return scope.getByRole('button', { name, exact: true })
}

function activeBoard(page: Page) {
  return page.getByRole('navigation', { name: 'Boards' }).locator('button[aria-pressed="true"]')
}

// Compare saved board coordinates, independently of the host's current pan and zoom.
async function snapshot(page: Page, action: string, perform: () => Promise<unknown>): Promise<Board> {
  const [response] = await Promise.all([
    page.waitForResponse(r => {
      if (!r.url().endsWith('/api/board')) return false
      const request = r.request().postDataJSON()
      return request.action === action && (action !== 'read' || request.payload.revision === undefined)
    }, { timeout: 8_000 }),
    perform(),
  ])
  expect(response.ok()).toBe(true)
  return response.json()
}

async function drag(page: Page, name: string, dx: number, dy: number) {
  const handle = button(page, name)
  await handle.hover()
  const box = await handle.boundingBox()
  if (!box) throw new Error('Missing canvas handle: ' + name)
  return snapshot(page, 'position', async () => {
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
  })
}

async function post(phone: Page, message: string) {
  await button(phone, 'Add note').first().tap()
  await phone.getByLabel('Your note').fill(message)
  await button(phone, 'Post note').tap()
  await expect(phone.getByRole('dialog')).toHaveCount(0)
}

test('boards keep separate feedback and share host-arranged sections and images', async ({ page: host, browser }) => {
  await host.goto('/#create')
  await host.getByLabel('Session title').fill('Field trip')
  await host.getByLabel('Your name').fill('Alex')
  await button(host, 'Movable sections').click()
  await button(host, 'Start session').click()
  await host.getByRole('button', { name: /Invite to session/ }).click()
  const code = await host.getByRole('dialog').getByText(/^[A-Z0-9]{6}$/).innerText()
  await button(host, 'Close').click()

  const sections = host.locator('[data-section]')
  await expect(sections).toHaveCount(3)
  for (const section of await sections.all()) await expect(section).toBeInViewport({ ratio: .99 })
  const original = await sections.first().boundingBox()
  await host.mouse.move(150, 170)
  await host.mouse.down()
  await host.mouse.move(400, 200, { steps: 6 })
  await host.mouse.up()
  expect((await sections.first().boundingBox())!.x).toBeCloseTo(original!.x + 250, 0)
  await button(host, 'Fit board to screen').click()
  await expect(sections.last()).toBeInViewport({ ratio: .99 })

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  try {
    await phone.goto('/')
    await phone.getByLabel('Room code').fill(code)
    await phone.getByLabel('Your name').fill('Kit')
    await button(phone, 'Join session').tap()
    await post(phone, 'We saw an owl')
    await expect(host.getByText('We saw an owl')).toBeVisible()

    await button(host, 'New board').click()
    const dialog = host.getByRole('dialog')
    await dialog.getByLabel('Board name').fill('Second round')
    await dialog.getByLabel('Section 1', { exact: true }).fill('Observations')
    await button(dialog, 'Add section').click()
    await dialog.getByLabel('Section 3', { exact: true }).fill('Ideas')
    await button(dialog, 'Grid').click()
    const created = await snapshot(host, 'newBoard', () => button(dialog, 'Create board').click())
    expect(created.boards).toHaveLength(2)
    for (const section of await sections.all()) await expect(section).toBeInViewport({ ratio: .99 })
    const [first, second, third] = created.boards[1].sections
    expect(second.x).toBeGreaterThan(first.x)
    expect(third.x).toBe(first.x)
    expect(third.y).toBeGreaterThan(first.y)
    await expect(activeBoard(host)).toHaveText('Second round')
    await expect(activeBoard(phone)).toHaveText('Second round')
    await expect(phone.getByText('We saw an owl')).toHaveCount(0)
    await post(phone, 'Tall trees')
    await expect(host.getByText('Tall trees')).toBeVisible()

    const movedSection = await drag(host, 'Move section 1', 64, 42)
    expect(movedSection.boards[1].sections[0].x).not.toBe(created.boards[1].sections[0].x)

    const png = await host.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 240
      canvas.height = 160
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#74b8f7'
      ctx.fillRect(0, 0, 240, 160)
      ctx.fillStyle = '#167249'
      ctx.fillRect(0, 90, 240, 70)
      return canvas.toDataURL().split(',')[1]
    })
    await button(host, 'Add image').click()
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'park.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    })
    const alt = 'The park'
    await dialog.getByLabel('Image description').fill(alt)
    const uploaded = await snapshot(host, 'addImage', () => button(dialog, 'Add image').click())
    expect(uploaded.boards[1].images[0]).not.toHaveProperty('data')
    const photo = phone.getByAltText(alt, { exact: true })
    await expect(photo).toBeVisible()
    await expect.poll(() => photo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)

    await button(phone, 'Canvas view').tap()
    await expect(phone.locator('[data-canvas]')).toBeVisible()
    for (const name of ['New board', 'Add image', 'Move section 1', 'Move image', 'Resize image']) {
      await expect(button(phone, name)).toHaveCount(0)
    }
    await button(host, 'Fit board to screen').click()
    await host.getByAltText(alt, { exact: true }).hover({ force: true })
    const moved = await drag(host, 'Move image', -68, -42)
    expect(moved.boards[1].images[0].x).not.toBe(uploaded.boards[1].images[0].x)
    await host.getByAltText(alt, { exact: true }).hover({ force: true })
    const resized = await drag(host, 'Resize image', -62, -36)
    expect(resized.boards[1].images[0].width).not.toBe(moved.boards[1].images[0].width)

    const restored = await snapshot(phone, 'read', () => phone.reload())
    expect(restored.boards[1]).toEqual(resized.boards[1])
    await expect(activeBoard(phone)).toHaveText('Second round')
    await expect(photo).toBeVisible()
    await expect(phone.getByText('Tall trees')).toBeVisible()
    await button(phone.getByRole('navigation', { name: 'Boards' }), 'Board 1').tap()
    await expect(phone.getByText('We saw an owl')).toBeVisible()
    await expect(phone.getByText('Tall trees')).toHaveCount(0)
    await expect(photo).toHaveCount(0)
    await button(phone.getByRole('navigation', { name: 'Boards' }), 'Second round').tap()
    await expect(photo).toBeVisible()
    // Switching the group must never redirect a draft to the new board.
    await button(phone, 'Add note').first().tap()
    await phone.getByLabel('Your note').fill('A late observation')
    const nav = host.getByRole('navigation', { name: 'Boards' })
    await button(nav, 'Board 1').click()
    await button(host, 'Bring everyone here').click()
    await expect(activeBoard(phone)).toHaveText('Board 1')
    await button(phone, 'Post note').tap()
    await expect(phone.getByRole('dialog')).toHaveCount(0)
    await expect(phone.getByText('A late observation')).toHaveCount(0)
    await button(nav, 'Second round').click()
    await expect(host.getByText('A late observation')).toBeVisible()
    await button(host, 'Bring everyone here').click()
    await expect(activeBoard(phone)).toHaveText('Second round')
    await expect(photo).toBeVisible()
    await button(host, 'Open image').click()
    await button(dialog, 'Remove image').click()
    await button(dialog, 'Remove').click()
    await expect(photo).toHaveCount(0)
    await expect(phone.getByText('Tall trees')).toBeVisible()
    await button(host, 'Session menu').click()
    await button(dialog, 'End session').click()
    await button(dialog, 'End session').click()
    await expect(phone.getByRole('status')).toContainText('ended or expired')
  } finally {
    await phone.close()
  }
})
