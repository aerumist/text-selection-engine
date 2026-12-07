import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createDemoServer } from '../../examples/serve.mjs'

const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium'

async function getWordPoint(page, selector, word) {
  return page.evaluate(
    ({ sel, targetWord }) => {
      const root = document.querySelector(sel)
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let node = walker.nextNode()
      while (node) {
        const idx = node.data.indexOf(targetWord)
        if (idx !== -1) {
          const range = document.createRange()
          range.setStart(node, idx)
          range.setEnd(node, idx + targetWord.length)
          const rect = range.getBoundingClientRect()
          return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
          }
        }
        node = walker.nextNode()
      }
      return null
    },
    { sel: selector, targetWord: word },
  )
}

async function run() {
  const server = createDemoServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}/`

  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  })

  try {
    // 1. Mobile touch emulation (Android Chrome viewport)
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    })
    const page = await mobileContext.newPage()
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto(baseUrl, { waitUntil: 'networkidle' })

    // Verify native selection suppression styles on container
    const userSelect = await page.evaluate(() => {
      const el = document.getElementById('passage-1')
      return getComputedStyle(el).userSelect
    })
    assert.equal(userSelect, 'none', 'Container should have user-select: none')

    // Verify fast swipe (scroll) does NOT trigger selection
    const ptUrban = await getWordPoint(page, '#passage-1', 'urbanization')
    assert.ok(ptUrban, 'Should find word urbanization')
    await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y)
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 1,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
          }),
        )
        window.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 1,
            pointerType: 'touch',
            clientX: x,
            clientY: y + 30,
          }),
        )
      },
      ptUrban,
    )
    await page.waitForTimeout(450)
    await page.evaluate(
      ({ x, y }) => {
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 1,
            pointerType: 'touch',
            clientX: x,
            clientY: y + 30,
          }),
        )
      },
      ptUrban,
    )
    const afterScrollSel = await page.evaluate(() => window.__annotator1.getSelection())
    assert.equal(afterScrollSel, null, 'Scroll movement must cancel long-press')

    // Long-press on "urbanization"
    await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y)
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 2,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
          }),
        )
      },
      ptUrban,
    )
    await page.waitForTimeout(450)
    await page.evaluate(
      ({ x, y }) => {
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 2,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
          }),
        )
      },
      ptUrban,
    )

    const longPressSel = await page.evaluate(() => ({
      custom: window.__annotator1.getSelection(),
      nativeText: window.getSelection()?.toString() ?? '',
      handlesVisible:
        getComputedStyle(document.querySelector('.tse-handles-layer')).display !== 'none',
      toolbarVisible:
        getComputedStyle(document.querySelector('.tse-toolbar-host')).display !== 'none',
    }))

    assert.equal(longPressSel.custom?.selectedText, 'urbanization')
    assert.equal(longPressSel.nativeText, '', 'Native selection must remain empty')
    assert.equal(longPressSel.handlesVisible, true, 'Selection handles must be visible')
    assert.equal(longPressSel.toolbarVisible, true, 'Toolbar must be visible')

    // Drag end handle across paragraphs to "counteract"
    const ptCounteract = await getWordPoint(page, '#passage-1', 'counteract')
    assert.ok(ptCounteract, 'Should find word counteract')
    const endHandleBox = await page
      .locator('.tse-handles-layer[data-tse-passage="ielts-passage-1"] [data-tse-handle="end"]')
      .boundingBox()
    assert.ok(endHandleBox, 'End handle must have bounding box')

    await page.evaluate(
      ({ hx, hy, tx, ty }) => {
        const handle = document.querySelector('.tse-handles-layer[data-tse-passage="ielts-passage-1"] [data-tse-handle="end"]')
        handle.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            pointerId: 3,
            pointerType: 'touch',
            clientX: hx,
            clientY: hy,
          }),
        )
        handle.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId: 3,
            pointerType: 'touch',
            clientX: tx,
            clientY: ty + 14,
          }),
        )
      },
      {
        hx: endHandleBox.x + endHandleBox.width / 2,
        hy: endHandleBox.y + endHandleBox.height / 2,
        tx: ptCounteract.rect.right,
        ty: ptCounteract.y,
      },
    )
    await page.waitForTimeout(40)
    await page.evaluate(
      ({ tx, ty }) => {
        const handle = document.querySelector('.tse-handles-layer[data-tse-passage="ielts-passage-1"] [data-tse-handle="end"]')
        handle.dispatchEvent(
          new PointerEvent('pointerup', {
            bubbles: true,
            pointerId: 3,
            pointerType: 'touch',
            clientX: tx,
            clientY: ty + 14,
          }),
        )
      },
      { tx: ptCounteract.rect.right, ty: ptCounteract.y },
    )

    const crossParaSel = await page.evaluate(() => window.__annotator1.getSelection())
    assert.ok(
      crossParaSel &&
        crossParaSel.selectedText.includes('urbanization') &&
        crossParaSel.selectedText.includes('\n') &&
        crossParaSel.selectedText.includes('counteract'),
      `Expected cross-paragraph selection, got: ${crossParaSel?.selectedText}`,
    )

    // Create highlight and note via built-in toolbar and verify persistence across reload
    const tb1 = page.locator('.tse-toolbar-host[data-tse-passage="ielts-passage-1"]')
    await tb1.locator('button[aria-label="Highlight selected text"]').click()
    await tb1.locator('button[aria-label="Note"]').click()
    await tb1.locator('.tse-note-textarea').fill('Cross-paragraph note')
    await tb1.locator('button[aria-label="Save note"]').click()

    await page.waitForTimeout(100)
    await page.reload({ waitUntil: 'networkidle' })
    const restoredNotes = await page.evaluate(() => window.__annotator1.getNotes())
    assert.equal(restoredNotes.length, 1)
    assert.equal(restoredNotes[0].note, 'Cross-paragraph note')

    // Verify inline input & button inside passage still work normally
    await page.locator('#gap-input').fill('wetlands')
    await page.locator('#check-gap-btn').click()
    const feedback = await page.locator('#gap-feedback').textContent()
    assert.equal(feedback, 'Correct!')

    assert.deepEqual(errors, [], 'Should have no uncaught page errors')
    await mobileContext.close()

    // 2. Desktop mouse interaction + overlay fallback mode + second instance independence
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    })
    const dPage = await desktopContext.newPage()
    await dPage.goto(baseUrl, { waitUntil: 'networkidle' })

    // Switch to overlay mode
    await dPage.selectOption('#render-mode-select', 'overlay')

    const ptPermeable = await getWordPoint(dPage, '#passage-1', 'permeable')
    assert.ok(ptPermeable)
    await dPage.mouse.dblclick(ptPermeable.x, ptPermeable.y)
    const dblSel = await dPage.evaluate(() => window.__annotator1.getSelection())
    assert.equal(dblSel?.selectedText, 'permeable')

    const overlayRectsCount = await dPage.locator('#passage-1 .tse-selection-rect').count()
    assert.ok(overlayRectsCount > 0, 'Overlay fallback must render selection rects')

    // Test mouse drag in passage-2 without affecting passage-1
    await dPage.locator('#passage-2').scrollIntoViewIfNeeded()
    const ptPolynesian = await getWordPoint(dPage, '#passage-2', 'Polynesian')
    const ptNavigators = await getWordPoint(dPage, '#passage-2', 'navigators')
    await dPage.mouse.move(ptPolynesian.rect.left + 2, ptPolynesian.y)
    await dPage.mouse.down()
    await dPage.mouse.move(ptNavigators.rect.right - 2, ptNavigators.y, { steps: 5 })
    await dPage.mouse.up()

    const p2Sel = await dPage.evaluate(() => window.__annotator2.getSelection())
    assert.ok(p2Sel && p2Sel.selectedText.includes('Polynesian navigators'))

    // Verify toolbar stays inside viewport
    const toolbarBox = await dPage
      .locator('.tse-toolbar-host[data-tse-passage="ielts-passage-2"]')
      .boundingBox()
    assert.ok(toolbarBox)
    assert.ok(toolbarBox.x >= 0 && toolbarBox.y >= 0)
    assert.ok(toolbarBox.x + toolbarBox.width <= 1280)

    await desktopContext.close()
    console.log('E2E Playwright Chromium tests passed!')
  } finally {
    await browser.close()
    server.close()
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
