import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  computeToolbarPosition,
  createLocalStoragePersistenceAdapter,
  createMemoryPersistenceAdapter,
  createTextAnnotator,
  isWebKitBrowser,
} from '../src'

describe('Annotations, Persistence, Overlay Fallback & Toolbar', () => {
  const cleanups: Array<() => void> = []
  const origUserAgentDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent')
  const origMaxTouchPointsDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'maxTouchPoints',
  )

  afterEach(() => {
    localStorage.clear()
    delete (Range.prototype as unknown as Record<string, unknown>).getClientRects
    delete (globalThis as unknown as Record<string, unknown>).Highlight
    if (typeof CSS !== 'undefined') {
      delete (CSS as unknown as Record<string, unknown>).highlights
    }
    if (origUserAgentDescriptor) {
      Object.defineProperty(Navigator.prototype, 'userAgent', origUserAgentDescriptor)
    }
    if (origMaxTouchPointsDescriptor) {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', origMaxTouchPointsDescriptor)
    }
    while (cleanups.length > 0) {
      cleanups.pop()!()
    }
    document.body.innerHTML = ''
  })

  test('creates, updates, overlaps, and removes highlights and notes with persistence', async () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Coastal wetlands absorb storm surges effectively.</p>'
    document.body.appendChild(container)

    const persistence = createLocalStoragePersistenceAdapter('test-suite:')
    const annotator = createTextAnnotator({
      container,
      passageId: 'ielts-01',
      annotations: { persistence },
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())
    await annotator.ready

    annotator.setSelection(0, 16) // "Coastal wetlands"
    const hl = annotator.createHighlight({ color: 'green' })
    expect(hl).not.toBeNull()
    expect(hl!.selectedText).toBe('Coastal wetlands')
    expect(hl!.color).toBe('green')

    // Overlapping note inside "wetlands absorb"
    annotator.setSelection(8, 23)
    const note = annotator.createNote('Key ecological buffer', { color: 'yellow' })
    expect(note).not.toBeNull()
    expect(note!.type).toBe('note')
    expect(note!.note).toBe('Key ecological buffer')

    const hits = annotator.getAnnotationsAtOffset(10)
    expect(hits.length).toBe(2)
    // Innermost (shorter length 15 vs 16) comes first
    expect(hits[0]!.id).toBe(note!.id)

    annotator.updateAnnotation(note!.id, { note: 'Updated note', color: 'pink' })
    expect(annotator.getNotes()[0]!.note).toBe('Updated note')
    expect(annotator.getNotes()[0]!.color).toBe('pink')

    // Wait for debounced localStorage save
    await new Promise((r) => setTimeout(r, 80))

    // Simulate reload into a fresh instance
    const container2 = document.createElement('div')
    container2.innerHTML = '<p>Coastal wetlands absorb storm surges effectively.</p>'
    document.body.appendChild(container2)

    const restored = createTextAnnotator({
      container: container2,
      passageId: 'ielts-01',
      annotations: { persistence },
      renderMode: 'overlay',
    })
    cleanups.push(() => restored.destroy())
    await restored.ready

    expect(restored.getAnnotations().length).toBe(2)
    expect(restored.getNotes()[0]!.note).toBe('Updated note')

    expect(restored.removeAnnotation(hl!.id)).toBe(true)
    expect(restored.getAnnotations().length).toBe(1)
  })

  test('re-anchors annotations when dynamic content is prepended', async () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Polynesian navigators used star paths.</p>'
    document.body.appendChild(container)

    const memory = createMemoryPersistenceAdapter()
    const annotator = createTextAnnotator({
      container,
      passageId: 'dyn-01',
      annotations: { persistence: memory },
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())
    await annotator.ready

    const start = annotator.getNormalizedText().indexOf('star paths')
    const ann = annotator.createHighlight({ startOffset: start, endOffset: start + 10 })
    expect(ann?.selectedText).toBe('star paths')

    // Prepend a new paragraph dynamically and refresh
    const intro = document.createElement('p')
    intro.textContent = 'Introductory context.'
    container.prepend(intro)
    annotator.refresh()

    const updated = annotator.getAnnotation(ann!.id)!
    expect(updated.startOffset).toBeGreaterThan(start)
    expect(annotator.getNormalizedText().slice(updated.startOffset, updated.endOffset)).toBe(
      'star paths',
    )
  })

  test('renders overlay fallback rects without wrapping DOM text nodes', async () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Overlay rendering test text.</p>'
    document.body.appendChild(container)

    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function () {
      return [
        { left: 10, top: 20, right: 90, bottom: 38, width: 80, height: 18, x: 10, y: 20, toJSON: () => ({}) },
      ]
    }

    const annotator = createTextAnnotator({
      container,
      passageId: 'ov-01',
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())
    await annotator.ready

    annotator.setSelection(0, 7)
    expect(container.querySelectorAll('.tse-selection-rect').length).toBeGreaterThan(0)

    annotator.createNote('Check overlay', { startOffset: 8, endOffset: 17, color: 'blue' })
    expect(container.querySelectorAll('.tse-highlight-rect').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.tse-note-underline').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.tse-note-badge').length).toBe(1)

    // Original paragraph DOM remains intact (no <mark> or <span> wrapping)
    expect(container.querySelector('p')!.innerHTML).toBe('Overlay rendering test text.')
  })

  test('positions floating toolbar within viewport bounds and responds to actions', () => {
    const posTopEdge = computeToolbarPosition({
      anchorRect: { left: 10, top: 5, right: 70, bottom: 25, width: 60, height: 20, x: 10, y: 5, toJSON: () => ({}) } as DOMRect,
      toolbarWidth: 220,
      toolbarHeight: 44,
      preferredPlacement: 'above',
      viewport: { left: 0, top: 0, width: 375, height: 667 },
    })
    // Flips below because top=5 leaves no space above, and clamps left >= 8
    expect(posTopEdge.placement).toBe('below')
    expect(posTopEdge.left).toBe(8)
    expect(posTopEdge.top).toBeGreaterThanOrEqual(25)

    const posRightEdge = computeToolbarPosition({
      anchorRect: { left: 340, top: 200, right: 370, bottom: 220, width: 30, height: 20, x: 340, y: 200, toJSON: () => ({}) } as DOMRect,
      toolbarWidth: 220,
      toolbarHeight: 44,
      preferredPlacement: 'above',
      viewport: { left: 0, top: 0, width: 375, height: 667 },
    })
    expect(posRightEdge.placement).toBe('above')
    expect(posRightEdge.left + 220).toBeLessThanOrEqual(375 - 8)

    // Toolbar DOM action integration
    const container = document.createElement('div')
    container.innerHTML = '<p>Interactive toolbar text</p>'
    document.body.appendChild(container)
    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function () {
      return [
        { left: 40, top: 120, right: 130, bottom: 140, width: 90, height: 20, x: 40, y: 120, toJSON: () => ({}) },
      ]
    }

    const annotator = createTextAnnotator({ container, passageId: 'tb-01' })
    cleanups.push(() => annotator.destroy())

    annotator.setSelection(0, 11)
    const toolbar = document.querySelector('.tse-toolbar-host') as HTMLElement
    expect(toolbar).not.toBeNull()
    expect(toolbar.getAttribute('role')).toBe('toolbar')
    expect(toolbar.style.display).toBe('block')
    expect(toolbar.querySelector('[aria-label="Highlight color"]')).toBeNull()

    const hlBtn = toolbar.querySelector('button[aria-label="Highlight selected text"]') as HTMLButtonElement
    hlBtn.click()
    expect(annotator.getAnnotations().length).toBe(1)
    expect(annotator.getAnnotations()[0]!.color).toBe('yellow')

    const noteBtn = toolbar.querySelector('button[aria-label="Note"]') as HTMLButtonElement
    noteBtn.click()
    const textarea = toolbar.querySelector('.tse-note-textarea') as HTMLTextAreaElement
    // Synchronous focus inside click handler (required for iPadOS WKWebView virtual keyboard)
    expect(document.activeElement).toBe(textarea)
    textarea.value = 'Toolbar note'
    const saveBtn = toolbar.querySelector('button[aria-label="Save note"]') as HTMLButtonElement
    saveBtn.click()
    expect(annotator.getNotes()[0]!.note).toBe('Toolbar note')
  })

  test('WebKit renderMode "auto" selects overlay fallback under user-select: none while keeping explicit custom-highlight', () => {
    // Mock CSS Custom Highlight API
    const mockRegistry = new Map<string, unknown>()
    if (typeof (globalThis as unknown as { CSS?: unknown }).CSS === 'undefined') {
      ;(globalThis as unknown as Record<string, unknown>).CSS = {}
    }
    ;(CSS as unknown as Record<string, unknown>).highlights = mockRegistry
    ;(globalThis as unknown as Record<string, unknown>).Highlight = class MockHighlight {
      priority = 0
      ranges: Range[]
      constructor(...ranges: Range[]) {
        this.ranges = ranges
      }
    }
    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function () {
      return [
        { left: 10, top: 20, right: 90, bottom: 38, width: 80, height: 18, x: 10, y: 20, toJSON: () => ({}) },
      ]
    }

    const setUA = (ua: string, maxTouchPoints = 0) => {
      Object.defineProperty(Navigator.prototype, 'userAgent', {
        configurable: true,
        get: () => ua,
      })
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {
        configurable: true,
        get: () => maxTouchPoints,
      })
    }

    // 1. iPadOS Chrome (CriOS / WKWebView) -> auto falls back to overlay
    setUA(
      'Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
      5,
    )
    expect(isWebKitBrowser()).toBe(true)

    const cIpad = document.createElement('div')
    cIpad.innerHTML = '<p>WebKit iPadOS overlay fallback test.</p>'
    document.body.appendChild(cIpad)

    const ipadAuto = createTextAnnotator({ container: cIpad, passageId: 'wk-ipad-auto' })
    cleanups.push(() => ipadAuto.destroy())
    ipadAuto.setSelection(0, 6)
    expect(cIpad.querySelectorAll('.tse-selection-rect').length).toBeGreaterThan(0)
    expect(mockRegistry.has('tse-selection')).toBe(false)

    // 2. iPadOS Safari in desktop website mode (Macintosh + maxTouchPoints > 1) -> auto falls back to overlay
    setUA(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
      5,
    )
    expect(isWebKitBrowser()).toBe(true)

    const cDesktopIpad = document.createElement('div')
    cDesktopIpad.innerHTML = '<p>Desktop-mode iPad Safari test.</p>'
    document.body.appendChild(cDesktopIpad)
    const ipadDesktopAuto = createTextAnnotator({
      container: cDesktopIpad,
      passageId: 'wk-ipad-desktop-auto',
    })
    cleanups.push(() => ipadDesktopAuto.destroy())
    ipadDesktopAuto.setSelection(0, 7)
    expect(cDesktopIpad.querySelectorAll('.tse-selection-rect').length).toBeGreaterThan(0)

    // 3. Explicit renderMode: 'custom-highlight' on WebKit is still honored
    const cExplicit = document.createElement('div')
    cExplicit.innerHTML = '<p>Explicit custom highlight mode.</p>'
    document.body.appendChild(cExplicit)
    const explicit = createTextAnnotator({
      container: cExplicit,
      passageId: 'wk-explicit',
      renderMode: 'custom-highlight',
    })
    cleanups.push(() => explicit.destroy())
    explicit.setSelection(0, 8)
    expect(cExplicit.querySelectorAll('.tse-selection-rect').length).toBe(0)
    expect(mockRegistry.has('tse-selection')).toBe(true)

    // 4. Android Chrome -> auto keeps Custom Highlight API
    mockRegistry.clear()
    setUA(
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      5,
    )
    expect(isWebKitBrowser()).toBe(false)
    const cAndroid = document.createElement('div')
    cAndroid.innerHTML = '<p>Android Chrome custom highlight.</p>'
    document.body.appendChild(cAndroid)
    const androidAuto = createTextAnnotator({ container: cAndroid, passageId: 'android-auto' })
    cleanups.push(() => androidAuto.destroy())
    androidAuto.setSelection(0, 7)
    expect(cAndroid.querySelectorAll('.tse-selection-rect').length).toBe(0)
    expect(mockRegistry.has('tse-selection')).toBe(true)
  })
})
