import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium, webkit } from 'playwright-core'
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

    // Verify fullscreen parent re-mounting keeps toolbar and handles inside document.fullscreenElement
    await dPage.evaluate(async () => {
      const p1 = document.getElementById('passage-1')
      await p1.requestFullscreen()
    })
    const ptUrbanFs = await getWordPoint(dPage, '#passage-1', 'urbanization')
    assert.ok(ptUrbanFs)
    await dPage.mouse.dblclick(ptUrbanFs.x, ptUrbanFs.y)
    const fsCheck = await dPage.evaluate(() => {
      const fsEl = document.fullscreenElement
      const tb = document.querySelector('.tse-toolbar-host[data-tse-passage="ielts-passage-1"]')
      const hl = document.querySelector('.tse-handles-layer[data-tse-passage="ielts-passage-1"]')
      return {
        isFs: fsEl === document.getElementById('passage-1'),
        tbInFs: Boolean(fsEl && tb && fsEl.contains(tb)),
        hlInFs: Boolean(fsEl && hl && fsEl.contains(hl)),
        tbVisible: tb ? getComputedStyle(tb).display !== 'none' : false,
      }
    })
    assert.equal(fsCheck.isFs, true, 'passage-1 should be fullscreenElement')
    assert.equal(fsCheck.tbInFs, true, 'Toolbar must mount inside fullscreenElement')
    assert.equal(fsCheck.hlInFs, true, 'Handles layer must mount inside fullscreenElement')
    assert.equal(fsCheck.tbVisible, true, 'Toolbar must be visible in fullscreen')
    await dPage.evaluate(() => document.exitFullscreen())

    await desktopContext.close()

    // 3. iPadOS / WebKit behavior emulation suite (overlay fallback, pointercancel resilience,
    //    post-long-press touch drag, Apple Pencil 'pen' drag, Element-at-0 caretRangeFromPoint,
    //    and synchronous note textarea focus)
    await runIpadBehaviorsSuite(browser, baseUrl, true)

    // 4. Real Playwright WebKit iPad emulation (when WebKit binary is installed)
    const webkitExe = webkit.executablePath()
    if (webkitExe && fs.existsSync(webkitExe)) {
      const wkBrowser = await webkit.launch({ headless: true })
      try {
        await runIpadBehaviorsSuite(wkBrowser, baseUrl, false)
        console.log('E2E Playwright WebKit iPad tests passed!')
      } finally {
        await wkBrowser.close()
      }
    } else {
      console.log(
        `Skipping native Playwright WebKit E2E launch (binary not installed at ${webkitExe}); simulated iPadOS WebKit suite passed in Chromium.`,
      )
    }

    console.log('E2E Playwright Chromium tests passed!')
  } finally {
    await browser.close()
    server.close()
  }
}

async function runIpadBehaviorsSuite(targetBrowser, baseUrl, simulateWebKitCaretQuirk) {
  const ipadContext = await targetBrowser.newContext({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  })
  const page = await ipadContext.newPage()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.addInitScript(() => {
    try {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {
        configurable: true,
        get: () => 5,
      })
    } catch {
      // Ignore if non-configurable
    }
  })

  if (simulateWebKitCaretQuirk) {
    // Emulate WebKit Bug under -webkit-user-select: none where caretRangeFromPoint returns
    // an ancestor Element at offset 0 instead of a Text node.
    await page.addInitScript(() => {
      document.caretRangeFromPoint = (x, y) => {
        const el = document.elementFromPoint(x, y)
        const target = el?.closest?.('#passage-1, #passage-2') ?? document.body
        const r = document.createRange()
        r.setStart(target, 0)
        r.collapse(true)
        return r
      }
    })
  }

  await page.goto(baseUrl, { waitUntil: 'networkidle' })

  // A. In auto renderMode on WebKit/iPadOS with user-select: none, overlay fallback must be chosen
  const ptPermeable = await getWordPoint(page, '#passage-1', 'permeable')
  assert.ok(ptPermeable, 'Should locate word permeable')

  await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    el.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 101,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      }),
    )
  }, ptPermeable)
  await page.waitForTimeout(440)

  // WebKit dispatches pointercancel at ~450ms while finger is still down
  await page.evaluate(() => {
    window.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        pointerId: 101,
        pointerType: 'touch',
        clientX: 0,
        clientY: 0,
      }),
    )
  })

  const afterCancelState = await page.evaluate(() => ({
    selection: window.__annotator1.getSelection(),
    overlayRects: document.querySelectorAll('#passage-1 .tse-selection-rect').length,
    toolbarDisplay: getComputedStyle(
      document.querySelector('.tse-toolbar-host[data-tse-passage="ielts-passage-1"]'),
    ).display,
    handlesDisplay: getComputedStyle(
      document.querySelector('.tse-handles-layer[data-tse-passage="ielts-passage-1"]'),
    ).display,
  }))

  assert.equal(afterCancelState.selection?.selectedText, 'permeable')
  assert.ok(afterCancelState.overlayRects > 0, 'WebKit auto mode must render overlay selection rects')
  assert.equal(afterCancelState.toolbarDisplay, 'block', 'Toolbar must stay open after pointercancel')
  assert.equal(afterCancelState.handlesDisplay, 'block', 'Handles must stay visible after pointercancel')

  // B. Verify synchronous textarea focus when clicking Note button in toolbar
  const syncFocusOk = await page.evaluate(() => {
    const tb = document.querySelector('.tse-toolbar-host[data-tse-passage="ielts-passage-1"]')
    const noteBtn = tb.querySelector('button[aria-label="Note"]')
    noteBtn.click()
    const ta = tb.querySelector('.tse-note-textarea')
    return Boolean(ta && document.activeElement === ta)
  })
  assert.equal(syncFocusOk, true, 'Note textarea must be focused synchronously inside click handler')

  // Save the note and verify overlay highlight + note badge render, then tap highlight to re-open
  const tb1 = page.locator('.tse-toolbar-host[data-tse-passage="ielts-passage-1"]')
  await tb1.locator('.tse-note-textarea').fill('iPad note')
  await tb1.locator('button[aria-label="Save note"]').click()

  const badgeCount = await page.locator('#passage-1 .tse-note-badge').count()
  assert.equal(badgeCount, 1, 'Overlay mode must render note badge')

  // Clear selection, then tap on the highlighted word "permeable" (even with Element-at-0 caret quirk)
  await page.evaluate(() => window.__annotator1.clearSelection())
  await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    el.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 102,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      }),
    )
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 102,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      }),
    )
  }, ptPermeable)

  const tappedAnnSel = await page.evaluate(() => window.__annotator1.getSelection())
  assert.equal(tappedAnnSel?.selectedText, 'permeable', 'Tapping highlight must re-select annotation')

  // C. Touch drag extension after long-press
  await page.evaluate(() => window.__annotator1.clearSelection())
  const ptAsphalt = await getWordPoint(page, '#passage-1', 'asphalt')
  const ptConcrete = await getWordPoint(page, '#passage-1', 'concrete')
  assert.ok(ptAsphalt && ptConcrete)

  await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    el.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 103,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      }),
    )
  }, ptAsphalt)
  await page.waitForTimeout(440)
  await page.evaluate(
    ({ x, y }) => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 103,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
        }),
      )
    },
    { x: ptConcrete.rect.right, y: ptConcrete.y },
  )
  await page.waitForTimeout(40)
  await page.evaluate(
    ({ x, y }) => {
      window.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 103,
          pointerType: 'touch',
          clientX: x,
          clientY: y,
        }),
      )
    },
    { x: ptConcrete.rect.right, y: ptConcrete.y },
  )

  const touchDragSel = await page.evaluate(() => window.__annotator1.getSelection())
  assert.ok(
    touchDragSel &&
      touchDragSel.selectedText.includes('asphalt') &&
      touchDragSel.selectedText.includes('concrete'),
    `Expected long-press touch drag extension, got: ${touchDragSel?.selectedText}`,
  )

  // D. Apple Pencil (pointerType === 'pen') drag selection on passage 2
  await page.locator('#passage-2').scrollIntoViewIfNeeded()
  const ptPolynesian = await getWordPoint(page, '#passage-2', 'Polynesian')
  const ptNavigators = await getWordPoint(page, '#passage-2', 'navigators')
  await page.evaluate(
    ({ sx, sy, ex, ey }) => {
      const el = document.elementFromPoint(sx, sy)
      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 104,
          pointerType: 'pen',
          clientX: sx,
          clientY: sy,
        }),
      )
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 104,
          pointerType: 'pen',
          clientX: ex,
          clientY: ey,
        }),
      )
    },
    {
      sx: ptPolynesian.rect.left + 2,
      sy: ptPolynesian.y,
      ex: ptNavigators.rect.right - 2,
      ey: ptNavigators.y,
    },
  )
  await page.waitForTimeout(40)
  await page.evaluate(
    ({ ex, ey }) => {
      window.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 104,
          pointerType: 'pen',
          clientX: ex,
          clientY: ey,
        }),
      )
    },
    { ex: ptNavigators.rect.right - 2, ey: ptNavigators.y },
  )

  const penSel = await page.evaluate(() => window.__annotator2.getSelection())
  assert.ok(
    penSel && penSel.selectedText.includes('Polynesian navigators'),
    `Expected Apple Pencil pen drag selection, got: ${penSel?.selectedText}`,
  )

  // E. Verify normal vertical scrolling in overflow-y: auto container still works
  const scrollResult = await page.evaluate(() => {
    const p1 = document.getElementById('passage-1')
    p1.style.maxHeight = '140px'
    const before = p1.scrollTop
    p1.scrollTop = 60
    return { before, after: p1.scrollTop }
  })
  assert.ok(scrollResult.after > scrollResult.before, 'Container vertical scroll must remain functional')

  assert.deepEqual(errors, [], 'iPadOS WebKit suite should have no uncaught page errors')
  await ipadContext.close()
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
