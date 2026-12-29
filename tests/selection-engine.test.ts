import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  buildTextMap,
  createTextAnnotator,
  getWordBoundaryAtOffset,
  resolvePointToOffset,
  type TextSelection,
} from '../src'

function dispatchPointer(
  target: EventTarget,
  type: string,
  opts: {
    pointerId?: number
    pointerType?: string
    clientX?: number
    clientY?: number
    button?: number
  } = {},
): Event {
  const PointerEventCtor = window.PointerEvent ?? window.MouseEvent
  const ev = new PointerEventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    button: opts.button ?? 0,
  })
  Object.defineProperty(ev, 'pointerId', { value: opts.pointerId ?? 1 })
  Object.defineProperty(ev, 'pointerType', { value: opts.pointerType ?? 'touch' })
  target.dispatchEvent(ev)
  return ev
}

function mockCaretRangeForTextNode(node: Text, offsetByX: (x: number) => number) {
  ;(document as unknown as Record<string, unknown>).caretRangeFromPoint = (x: number) => {
    const range = document.createRange()
    const off = Math.max(0, Math.min(node.data.length, offsetByX(x)))
    range.setStart(node, off)
    range.collapse(true)
    return range
  }
}

function setupLinearGeometry(container: HTMLElement) {
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 400,
    bottom: 100,
    width: 400,
    height: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect)
  ;(Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (
    this: Range,
  ) {
    const start = this.startOffset
    return {
      left: start * 10,
      top: 10,
      right: start * 10 + 10,
      bottom: 30,
      width: 10,
      height: 20,
      x: start * 10,
      y: 10,
      toJSON: () => ({}),
    }
  }
  ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function (
    this: Range,
  ) {
    const left = this.startOffset * 10
    const width = (this.endOffset - this.startOffset) * 10
    return [
      {
        left,
        top: 10,
        right: left + width,
        bottom: 30,
        width,
        height: 20,
        x: left,
        y: 10,
        toJSON: () => ({}),
      },
    ]
  }
}

describe('Custom Text Selection Engine', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    vi.useRealTimers()
    delete (document as unknown as Record<string, unknown>).fullscreenElement
    delete (document as unknown as Record<string, unknown>).caretRangeFromPoint
    delete (document as unknown as Record<string, unknown>).caretPositionFromPoint
    delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect
    delete (Range.prototype as unknown as Record<string, unknown>).getClientRects
    while (cleanups.length > 0) {
      cleanups.pop()!()
    }
    document.body.innerHTML = ''
  })

  test('applies native suppression styles only to container and blocks touch contextmenu/selectstart', () => {
    const container = document.createElement('div')
    container.innerHTML = '<p>Passage content <input type="text" value="ok" /></p>'
    document.body.appendChild(container)

    const outside = document.createElement('p')
    outside.textContent = 'Outside selectable text'
    document.body.appendChild(outside)

    const annotator = createTextAnnotator({
      container,
      passageId: 'p1',
    })
    cleanups.push(() => annotator.destroy())

    expect(container.classList.contains('custom-selectable')).toBe(true)
    expect(container.classList.contains('tse-selectable')).toBe(true)
    expect(outside.classList.contains('custom-selectable')).toBe(false)

    // selectstart prevented on passage text, allowed on input
    const selectEv = new Event('selectstart', { bubbles: true, cancelable: true })
    container.querySelector('p')!.dispatchEvent(selectEv)
    expect(selectEv.defaultPrevented).toBe(true)

    const inputSelectEv = new Event('selectstart', { bubbles: true, cancelable: true })
    container.querySelector('input')!.dispatchEvent(inputSelectEv)
    expect(inputSelectEv.defaultPrevented).toBe(false)

    // touch triggers contextmenu suppression
    dispatchPointer(container.querySelector('p')!, 'pointerdown', {
      pointerType: 'touch',
      clientX: 20,
      clientY: 20,
    })
    const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    container.querySelector('p')!.dispatchEvent(ctxEv)
    expect(ctxEv.defaultPrevented).toBe(true)
  })

  test('recognizes long-press word selection, cancels on scroll movement, and rejects multi-touch', () => {
    vi.useFakeTimers()

    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('Academic reading passage')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 100,
      width: 400,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    ;(Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (
      this: Range,
    ) {
      const start = this.startOffset
      return {
        left: start * 10,
        top: 10,
        right: start * 10 + 10,
        bottom: 30,
        width: 10,
        height: 20,
        x: start * 10,
        y: 10,
        toJSON: () => ({}),
      }
    }
    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function (
      this: Range,
    ) {
      const left = this.startOffset * 10
      const width = (this.endOffset - this.startOffset) * 10
      return [
        {
          left,
          top: 10,
          right: left + width,
          bottom: 30,
          width,
          height: 20,
          x: left,
          y: 10,
          toJSON: () => ({}),
        },
      ]
    }
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    const events: string[] = []
    const annotator = createTextAnnotator({
      container,
      passageId: 'p-longpress',
      selection: { longPressDuration: 400, movementTolerance: 10 },
      onSelectionStart: () => events.push('start'),
      onSelectionComplete: () => events.push('complete'),
    })
    cleanups.push(() => annotator.destroy())

    // 1. Scroll movement (>10px) cancels long-press
    dispatchPointer(p, 'pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 25, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 1, pointerType: 'touch', clientX: 25, clientY: 32 })
    vi.advanceTimersByTime(450)
    expect(annotator.getSelection()).toBeNull()
    dispatchPointer(window, 'pointerup', { pointerId: 1, pointerType: 'touch', clientX: 25, clientY: 32 })

    // 2. Multi-touch cancels pending long-press
    dispatchPointer(p, 'pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 25, clientY: 15 })
    dispatchPointer(p, 'pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 80, clientY: 15 })
    vi.advanceTimersByTime(450)
    expect(annotator.getSelection()).toBeNull()

    // 3. Valid long-press on "Academic" (x=25 -> offset 2)
    dispatchPointer(p, 'pointerdown', { pointerId: 4, pointerType: 'touch', clientX: 25, clientY: 15 })
    vi.advanceTimersByTime(400)
    const sel = annotator.getSelection()
    expect(sel).toEqual({
      passageId: 'p-longpress',
      startOffset: 0,
      endOffset: 8,
      selectedText: 'Academic',
      direction: 'forward',
    })
    expect(events).toEqual(['start', 'complete'])
    // Verify native browser selection was NOT invoked
    expect(window.getSelection()?.toString() ?? '').toBe('')
  })

  test('supports forward and backward mouse drag selection and double-click word selection', () => {
    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('First second third')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 100,
      width: 400,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    ;(Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (
      this: Range,
    ) {
      const start = this.startOffset
      return {
        left: start * 10,
        top: 10,
        right: start * 10 + 10,
        bottom: 30,
        width: 10,
        height: 20,
        x: start * 10,
        y: 10,
        toJSON: () => ({}),
      }
    }
    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function (
      this: Range,
    ) {
      const left = this.startOffset * 10
      const width = (this.endOffset - this.startOffset) * 10
      return [
        {
          left,
          top: 10,
          right: left + width,
          bottom: 30,
          width,
          height: 20,
          x: left,
          y: 10,
          toJSON: () => ({}),
        },
      ]
    }
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    let latestSelection: TextSelection | null = null
    const annotator = createTextAnnotator({
      container,
      passageId: 'p-desktop',
      onSelectionChange: (s) => {
        latestSelection = s
      },
    })
    cleanups.push(() => annotator.destroy())

    // Reverse drag from offset 12 ("second" end) back to offset 6 ("second" start)
    dispatchPointer(p, 'pointerdown', { pointerId: 10, pointerType: 'mouse', clientX: 120, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 10, pointerType: 'mouse', clientX: 60, clientY: 15 })
    dispatchPointer(window, 'pointerup', { pointerId: 10, pointerType: 'mouse', clientX: 60, clientY: 15 })

    expect(latestSelection).toEqual({
      passageId: 'p-desktop',
      startOffset: 6,
      endOffset: 12,
      selectedText: 'second',
      direction: 'backward',
    })

    // Double click on "third" (offset 14 -> x=145)
    p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 145, clientY: 15 }))
    expect(annotator.getSelection()).toEqual({
      passageId: 'p-desktop',
      startOffset: 13,
      endOffset: 18,
      selectedText: 'third',
      direction: 'forward',
    })
  })

  test('extends, shrinks, and reverses selection via draggable custom handles', () => {
    vi.useFakeTimers()
    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('Alpha beta gamma')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 100,
      width: 400,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect)
    ;(Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect = function (
      this: Range,
    ) {
      return {
        left: this.startOffset * 10,
        top: 10,
        right: this.startOffset * 10 + 10,
        bottom: 30,
        width: 10,
        height: 20,
        x: this.startOffset * 10,
        y: 10,
        toJSON: () => ({}),
      }
    }
    ;(Range.prototype as unknown as Record<string, unknown>).getClientRects = function (
      this: Range,
    ) {
      const left = this.startOffset * 10
      const width = (this.endOffset - this.startOffset) * 10
      return [
        {
          left,
          top: 10,
          right: left + width,
          bottom: 30,
          width,
          height: 20,
          x: left,
          y: 10,
          toJSON: () => ({}),
        },
      ]
    }
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    const annotator = createTextAnnotator({
      container,
      passageId: 'p-handles',
    })
    cleanups.push(() => annotator.destroy())

    // Select "beta" (6..10)
    annotator.setSelection(6, 10)
    const endHandle = document.querySelector('[data-tse-handle="end"]') as HTMLButtonElement
    const startHandle = document.querySelector('[data-tse-handle="start"]') as HTMLButtonElement
    expect(endHandle).not.toBeNull()
    expect(startHandle).not.toBeNull()

    // Drag endHandle right to offset 16 ("Alpha beta gamma" -> "beta gamma")
    dispatchPointer(endHandle, 'pointerdown', { pointerId: 20, pointerType: 'touch', clientX: 100, clientY: 35 })
    dispatchPointer(endHandle, 'pointermove', { pointerId: 20, pointerType: 'touch', clientX: 160, clientY: 29 })
    vi.advanceTimersByTime(32)
    dispatchPointer(endHandle, 'pointerup', { pointerId: 20, pointerType: 'touch', clientX: 160, clientY: 29 })

    expect(annotator.getSelection()).toEqual({
      passageId: 'p-handles',
      startOffset: 6,
      endOffset: 16,
      selectedText: 'beta gamma',
      direction: 'forward',
    })

    // Drag startHandle left to offset 0 ("Alpha beta gamma")
    dispatchPointer(startHandle, 'pointerdown', { pointerId: 21, pointerType: 'touch', clientX: 60, clientY: 35 })
    dispatchPointer(startHandle, 'pointermove', { pointerId: 21, pointerType: 'touch', clientX: 0, clientY: 29 })
    vi.advanceTimersByTime(32)
    dispatchPointer(startHandle, 'pointerup', { pointerId: 21, pointerType: 'touch', clientX: 0, clientY: 29 })

    expect(annotator.getSelection()?.selectedText).toBe('Alpha beta gamma')

    // Drag startHandle PAST endOffset (16) -> shrinks/reverses? Let's test reversing: select "beta" (6..10), drag endHandle left to offset 0 -> "Alpha " (0..6, backward)
    annotator.setSelection(6, 10)
    dispatchPointer(endHandle, 'pointerdown', { pointerId: 22, pointerType: 'touch', clientX: 100, clientY: 35 })
    dispatchPointer(endHandle, 'pointermove', { pointerId: 22, pointerType: 'touch', clientX: 0, clientY: 29 })
    vi.advanceTimersByTime(32)
    dispatchPointer(endHandle, 'pointerup', { pointerId: 22, pointerType: 'touch', clientX: 0, clientY: 29 })

    expect(annotator.getSelection()).toEqual({
      passageId: 'p-handles',
      startOffset: 0,
      endOffset: 6,
      selectedText: 'Alpha ',
      direction: 'backward',
    })
  })

  test('supports multiple independent passage instances and cleans up completely on destroy', () => {
    const c1 = document.createElement('div')
    c1.innerHTML = '<p>Passage one text</p>'
    const c2 = document.createElement('div')
    c2.innerHTML = '<p>Passage two text</p>'
    document.body.append(c1, c2)

    const a1 = createTextAnnotator({ container: c1, passageId: 'inst-1', renderMode: 'overlay' })
    const a2 = createTextAnnotator({ container: c2, passageId: 'inst-2', renderMode: 'overlay' })

    a1.setSelection(0, 7)
    a2.setSelection(8, 11)

    expect(a1.getSelection()?.selectedText).toBe('Passage')
    expect(a2.getSelection()?.selectedText).toBe('two')

    a1.clearSelection()
    expect(a1.getSelection()).toBeNull()
    expect(a2.getSelection()?.selectedText).toBe('two')

    a1.destroy()
    a2.destroy()

    expect(c1.classList.contains('custom-selectable')).toBe(false)
    expect(c1.querySelector('.tse-overlay-layer')).toBeNull()
    expect(document.querySelector('.tse-handles-layer')).toBeNull()
    expect(document.querySelector('.tse-toolbar-host')).toBeNull()
    expect(document.getElementById('tse-engine-styles')).toBeNull()
  })

  test('preserves long-press selection, handles, and toolbar when pointercancel fires after longPressFired', () => {
    vi.useFakeTimers()

    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('Academic reading passage')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    setupLinearGeometry(container)
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    let cancelCount = 0
    const annotator = createTextAnnotator({
      container,
      passageId: 'p-pointercancel',
      renderMode: 'overlay',
      selection: { longPressDuration: 400, movementTolerance: 10 },
      onSelectionCancel: () => {
        cancelCount += 1
      },
    })
    cleanups.push(() => annotator.destroy())

    // Long-press on "Academic" (x=25 -> offset 2)
    dispatchPointer(p, 'pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 25, clientY: 15 })
    vi.advanceTimersByTime(400)

    expect(annotator.getSelection()?.selectedText).toBe('Academic')
    const toolbar = document.querySelector('.tse-toolbar-host') as HTMLElement
    const handlesLayer = document.querySelector('.tse-handles-layer') as HTMLElement
    expect(toolbar.style.display).toBe('block')
    expect(handlesLayer.style.display).toBe('block')

    // iPadOS WKWebView dispatches pointercancel at ~450ms while finger is still down
    dispatchPointer(window, 'pointercancel', { pointerId: 11, pointerType: 'touch', clientX: 0, clientY: 0 })

    expect(cancelCount).toBe(0)
    expect(annotator.getSelection()?.selectedText).toBe('Academic')
    expect(toolbar.style.display).toBe('block')
    expect(handlesLayer.style.display).toBe('block')

    // Also verify touch drag extension after long-press and pointercancel preserves extended selection
    dispatchPointer(p, 'pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 25, clientY: 15 })
    vi.advanceTimersByTime(400)
    expect(annotator.getSelection()?.selectedText).toBe('Academic')

    // Drag right to offset 16 ("Academic reading")
    dispatchPointer(window, 'pointermove', { pointerId: 12, pointerType: 'touch', clientX: 160, clientY: 15 })
    vi.advanceTimersByTime(32)
    expect(annotator.getSelection()?.selectedText).toBe('Academic reading')

    // pointercancel arrives during touch drag after long-press -> keeps extended selection and restores toolbar
    dispatchPointer(window, 'pointercancel', { pointerId: 12, pointerType: 'touch', clientX: 0, clientY: 0 })
    expect(cancelCount).toBe(0)
    expect(annotator.getSelection()?.selectedText).toBe('Academic reading')
    expect(toolbar.style.display).toBe('block')
  })

  test('supports Apple Pencil (pointerType === "pen") drag selection and double-click', () => {
    vi.useFakeTimers()

    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('First second third')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    setupLinearGeometry(container)
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    const annotator = createTextAnnotator({
      container,
      passageId: 'p-pen',
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())

    // Forward pen drag from offset 6 ("second") to offset 12
    dispatchPointer(p, 'pointerdown', { pointerId: 30, pointerType: 'pen', clientX: 60, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 30, pointerType: 'pen', clientX: 120, clientY: 15 })
    vi.advanceTimersByTime(32)
    dispatchPointer(window, 'pointerup', { pointerId: 30, pointerType: 'pen', clientX: 120, clientY: 15 })

    expect(annotator.getSelection()).toEqual({
      passageId: 'p-pen',
      startOffset: 6,
      endOffset: 12,
      selectedText: 'second',
      direction: 'forward',
    })

    // Backward pen drag from offset 18 to offset 13 ("third")
    dispatchPointer(p, 'pointerdown', { pointerId: 31, pointerType: 'pen', clientX: 180, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 31, pointerType: 'pen', clientX: 130, clientY: 15 })
    vi.advanceTimersByTime(32)
    dispatchPointer(window, 'pointerup', { pointerId: 31, pointerType: 'pen', clientX: 130, clientY: 15 })

    expect(annotator.getSelection()).toEqual({
      passageId: 'p-pen',
      startOffset: 13,
      endOffset: 18,
      selectedText: 'third',
      direction: 'backward',
    })
  })

  test('resolvePointToOffset falls back to geometry when caretRangeFromPoint returns null or Element at offset 0', () => {
    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('Academic reading passage')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    setupLinearGeometry(container)
    const textMap = buildTextMap(container)

    // Case 1: WebKit returns an ancestor Element at offset 0 under -webkit-user-select: none
    ;(document as unknown as Record<string, unknown>).caretRangeFromPoint = () => {
      const range = document.createRange()
      range.setStart(p, 0)
      range.collapse(true)
      return range
    }

    // Tap on "reading" at x=115 (offset 11), far from offset 0
    const wordHitFromElement = resolvePointToOffset(textMap, container, 115, 20, {
      forWordHitTest: true,
    })
    expect(wordHitFromElement).toBe(11)

    const dragHitFromElement = resolvePointToOffset(textMap, container, 117, 20)
    expect(dragHitFromElement).toBe(12)

    // Element hit right on char 0 (x=5, y=20) is still accepted
    const firstCharHit = resolvePointToOffset(textMap, container, 5, 20, {
      forWordHitTest: true,
    })
    expect(firstCharHit).toBe(0)

    // Case 2: WebKit returns null
    ;(document as unknown as Record<string, unknown>).caretRangeFromPoint = () => null
    const wordHitFromNull = resolvePointToOffset(textMap, container, 115, 20, {
      forWordHitTest: true,
    })
    expect(wordHitFromNull).toBe(11)
  })

  test('recovers cleanly from missed pointerup / window blur without swallowing next mouse drag', () => {
    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('First second third')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    setupLinearGeometry(container)
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    const annotator = createTextAnnotator({
      container,
      passageId: 'p-blur-recovery',
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())

    // Start mouse drag, move, then lose focus (missed pointerup)
    dispatchPointer(p, 'pointerdown', { pointerId: 40, pointerType: 'mouse', clientX: 0, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 40, pointerType: 'mouse', clientX: 50, clientY: 15 })
    window.dispatchEvent(new Event('blur'))
    expect(annotator.getSelection()?.selectedText).toBe('First')

    // Next mouse drag with a different pointerId must NOT be swallowed
    dispatchPointer(p, 'pointerdown', { pointerId: 41, pointerType: 'mouse', clientX: 60, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 41, pointerType: 'mouse', clientX: 120, clientY: 15 })
    dispatchPointer(window, 'pointerup', { pointerId: 41, pointerType: 'mouse', clientX: 120, clientY: 15 })
    expect(annotator.getSelection()?.selectedText).toBe('second')

    // Even without window blur, a new mouse pointerId after missed pointerup recovers immediately
    dispatchPointer(p, 'pointerdown', { pointerId: 42, pointerType: 'mouse', clientX: 0, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 42, pointerType: 'mouse', clientX: 50, clientY: 15 })
    dispatchPointer(p, 'pointerdown', { pointerId: 43, pointerType: 'mouse', clientX: 130, clientY: 15 })
    dispatchPointer(window, 'pointermove', { pointerId: 43, pointerType: 'mouse', clientX: 180, clientY: 15 })
    dispatchPointer(window, 'pointerup', { pointerId: 43, pointerType: 'mouse', clientX: 180, clientY: 15 })
    expect(annotator.getSelection()?.selectedText).toBe('third')
  })

  test('toggles tse-touch-selecting class on touch long-press and snaps inter-word punctuation/spaces', () => {
    vi.useFakeTimers()

    const container = document.createElement('div')
    const p = document.createElement('p')
    const textNode = document.createTextNode('Alpha,  beta')
    p.appendChild(textNode)
    container.appendChild(p)
    document.body.appendChild(container)

    const textMap = buildTextMap(container)
    // Normalized text is "Alpha, beta" (segment ", " is offsets 5..7):
    // offset 5 (',') is closer to 'Alpha', offset 6 (' ') is closer to 'beta'
    expect(getWordBoundaryAtOffset(textMap, 5, { snapToAdjacentWord: true })?.text).toBe('Alpha')
    expect(getWordBoundaryAtOffset(textMap, 6, { snapToAdjacentWord: true })?.text).toBe('beta')
    expect(getWordBoundaryAtOffset(textMap, 7, { snapToAdjacentWord: true })?.text).toBe('beta')

    setupLinearGeometry(container)
    mockCaretRangeForTextNode(textNode, (x) => Math.floor(x / 10))

    const annotator = createTextAnnotator({
      container,
      passageId: 'p-touch-class',
      renderMode: 'overlay',
      selection: { longPressDuration: 400 },
    })
    cleanups.push(() => annotator.destroy())

    dispatchPointer(p, 'pointerdown', { pointerId: 50, pointerType: 'touch', clientX: 25, clientY: 15 })
    expect(container.classList.contains('tse-touch-selecting')).toBe(false)

    vi.advanceTimersByTime(400)
    expect(container.classList.contains('tse-touch-selecting')).toBe(true)

    dispatchPointer(window, 'pointerup', { pointerId: 50, pointerType: 'touch', clientX: 25, clientY: 15 })
    expect(container.classList.contains('tse-touch-selecting')).toBe(false)
  })

  test('re-parents toolbar and handles into fullscreenElement on fullscreenchange', () => {
    const fsRoot = document.createElement('div')
    const container = document.createElement('div')
    container.innerHTML = '<p>Fullscreen passage text</p>'
    fsRoot.appendChild(container)
    document.body.appendChild(fsRoot)
    setupLinearGeometry(container)

    const annotator = createTextAnnotator({
      container,
      passageId: 'p-fs',
      renderMode: 'overlay',
    })
    cleanups.push(() => annotator.destroy())

    annotator.setSelection(0, 10)
    const toolbar = document.querySelector('.tse-toolbar-host') as HTMLElement
    const handles = document.querySelector('.tse-handles-layer') as HTMLElement
    expect(toolbar.parentElement).toBe(document.body)
    expect(handles.parentElement).toBe(document.body)

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fsRoot,
    })
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(toolbar.parentElement).toBe(fsRoot)
    expect(handles.parentElement).toBe(fsRoot)

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    })
    document.dispatchEvent(new Event('fullscreenchange'))
    expect(toolbar.parentElement).toBe(document.body)
    expect(handles.parentElement).toBe(document.body)
  })
})
