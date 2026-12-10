import type { TypedEventEmitter } from '../core/events'
import { selectionsEqual, type EngineState } from '../core/state'
import { resolvePointToOffset } from '../text/position-mapper'
import { createRangeFromOffsets } from '../text/range-factory'
import type { TextMap } from '../text/text-map'
import { getParagraphBoundaryAtOffset, getWordBoundaryAtOffset } from '../text/word-boundary'
import type { SelectionDirection, TextAnnotatorEvents, TextSelection } from '../types'
import { clamp } from '../utils/dom'
import type { HandleKind } from './selection-handles'

export interface SelectionManagerOptions {
  state: EngineState
  events: TypedEventEmitter<TextAnnotatorEvents>
  getTextMap: () => TextMap
  selectWordsOnLongPress: boolean
}

export class SelectionManager {
  private readonly state: EngineState
  private readonly events: TypedEventEmitter<TextAnnotatorEvents>
  private readonly getTextMap: () => TextMap
  private readonly selectWordsOnLongPress: boolean

  private dragAnchorOffset: number | null = null
  private anchorSelectionRange: { start: number; end: number } | null = null
  private handleFixedOffset: number | null = null
  private rafPending = false
  private pendingMovePoint: { x: number; y: number } | null = null
  private onVisualSync?: () => void

  constructor(options: SelectionManagerOptions) {
    this.state = options.state
    this.events = options.events
    this.getTextMap = options.getTextMap
    this.selectWordsOnLongPress = options.selectWordsOnLongPress
  }

  setVisualSyncCallback(cb: () => void): void {
    this.onVisualSync = cb
  }

  getSelection(): TextSelection | null {
    return this.state.selection ? { ...this.state.selection } : null
  }

  getSelectionRange(): Range | null {
    const sel = this.state.selection
    if (!sel) return null
    return createRangeFromOffsets(this.getTextMap(), sel.startOffset, sel.endOffset)
  }

  setSelectionOffsets(
    startOffset: number,
    endOffset: number,
    direction: SelectionDirection = 'forward',
    emitComplete = false,
  ): TextSelection | null {
    const textMap = this.getTextMap()
    const a = clamp(startOffset, 0, textMap.charLength)
    const b = clamp(endOffset, 0, textMap.charLength)
    const start = Math.min(a, b)
    const end = Math.max(a, b)

    if (end <= start) {
      this.clearSelection()
      return null
    }

    const next: TextSelection = {
      passageId: this.state.passageId,
      startOffset: start,
      endOffset: end,
      selectedText: textMap.slice(start, end),
      direction,
    }

    const changed = !selectionsEqual(this.state.selection, next)
    this.state.selection = next
    this.state.activeAnnotationId = null

    if (changed) {
      this.events.emit('selectionchange', { ...next })
    }
    this.onVisualSync?.()

    if (emitComplete) {
      this.events.emit('selectioncomplete', { ...next })
    }

    return { ...next }
  }

  selectWordAtPoint(clientX: number, clientY: number, snapToAdjacentWord = true): TextSelection | null {
    const textMap = this.getTextMap()
    const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, {
      forWordHitTest: true,
    })
    if (offset === null) return null

    if (!this.selectWordsOnLongPress && !snapToAdjacentWord) {
      return this.setSelectionOffsets(offset, Math.min(textMap.charLength, offset + 1), 'forward', true)
    }

    const boundary = getWordBoundaryAtOffset(textMap, offset, {
      snapToAdjacentWord,
    })
    if (!boundary) return null

    this.events.emit('selectionstart', null)
    return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, 'forward', true)
  }

  selectWordAtPointAlways(clientX: number, clientY: number): TextSelection | null {
    const textMap = this.getTextMap()
    const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, {
      forWordHitTest: true,
    })
    if (offset === null) return null

    const boundary = getWordBoundaryAtOffset(textMap, offset, {
      snapToAdjacentWord: true,
    })
    if (!boundary) return null

    this.events.emit('selectionstart', null)
    return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, 'forward', true)
  }

  selectParagraphAtPoint(clientX: number, clientY: number): TextSelection | null {
    const textMap = this.getTextMap()
    const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, {
      forWordHitTest: true,
    })
    if (offset === null) return null
    const boundary = getParagraphBoundaryAtOffset(textMap, offset)
    if (!boundary) return null

    this.events.emit('selectionstart', null)
    return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, 'forward', true)
  }

  startDragAtPoint(clientX: number, clientY: number): void {
    const textMap = this.getTextMap()
    const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY)
    if (offset === null) return

    this.anchorSelectionRange = null
    this.dragAnchorOffset = offset
    this.state.isSelecting = true
    this.state.activeAnnotationId = null
    this.events.emit('selectionstart', this.getSelection())
  }

  startDragFromSelection(clientX: number, clientY: number): void {
    const sel = this.state.selection
    if (!sel) {
      this.startDragAtPoint(clientX, clientY)
      return
    }
    this.anchorSelectionRange = { start: sel.startOffset, end: sel.endOffset }
    this.dragAnchorOffset = sel.startOffset
    this.state.isSelecting = true
    this.state.activeAnnotationId = null
    this.events.emit('selectionstart', { ...sel })
  }

  extendDragToPoint(clientX: number, clientY: number): void {
    if (this.dragAnchorOffset === null) return
    this.pendingMovePoint = { x: clientX, y: clientY }
    if (this.rafPending) return

    this.rafPending = true
    const run = () => {
      this.rafPending = false
      const pt = this.pendingMovePoint
      this.pendingMovePoint = null
      if (!pt || this.dragAnchorOffset === null) return

      const textMap = this.getTextMap()
      const focusOffset = resolvePointToOffset(textMap, textMap.container, pt.x, pt.y)
      if (focusOffset === null) return

      const anchorRange = this.anchorSelectionRange
      if (anchorRange) {
        if (focusOffset >= anchorRange.end) {
          this.setSelectionOffsets(anchorRange.start, focusOffset, 'forward', false)
        } else if (focusOffset <= anchorRange.start) {
          this.setSelectionOffsets(focusOffset, anchorRange.end, 'backward', false)
        } else {
          this.setSelectionOffsets(anchorRange.start, anchorRange.end, 'forward', false)
        }
        return
      }

      const anchor = this.dragAnchorOffset
      if (focusOffset === anchor) {
        if (this.state.selection !== null) {
          this.state.selection = null
          this.events.emit('selectionchange', null)
          this.onVisualSync?.()
        }
        return
      }

      const direction: SelectionDirection = focusOffset >= anchor ? 'forward' : 'backward'
      this.setSelectionOffsets(anchor, focusOffset, direction, false)
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run)
    } else {
      run()
    }
  }

  finishDrag(clientX: number, clientY: number): void {
    if (this.dragAnchorOffset === null) return
    const textMap = this.getTextMap()
    const focusOffset = resolvePointToOffset(textMap, textMap.container, clientX, clientY)
    const anchor = this.dragAnchorOffset
    const anchorRange = this.anchorSelectionRange
    this.dragAnchorOffset = null
    this.anchorSelectionRange = null
    this.pendingMovePoint = null
    this.state.isSelecting = false

    if (anchorRange && focusOffset !== null) {
      if (focusOffset >= anchorRange.end) {
        this.setSelectionOffsets(anchorRange.start, focusOffset, 'forward', true)
      } else if (focusOffset <= anchorRange.start) {
        this.setSelectionOffsets(focusOffset, anchorRange.end, 'backward', true)
      } else {
        this.setSelectionOffsets(anchorRange.start, anchorRange.end, 'forward', true)
      }
      return
    }

    if (focusOffset !== null && focusOffset !== anchor) {
      const direction: SelectionDirection = focusOffset >= anchor ? 'forward' : 'backward'
      this.setSelectionOffsets(anchor, focusOffset, direction, true)
    } else if (this.state.selection) {
      this.events.emit('selectioncomplete', { ...this.state.selection })
      this.onVisualSync?.()
    } else {
      this.clearSelection()
    }
  }

  startHandleDrag(kind: HandleKind): void {
    const sel = this.state.selection
    if (!sel) return
    this.state.isDraggingHandle = true
    this.state.isSelecting = true
    this.handleFixedOffset = kind === 'start' ? sel.endOffset : sel.startOffset
    this.events.emit('selectionstart', { ...sel })
  }

  moveHandleDrag(kind: HandleKind, clientX: number, clientY: number): void {
    if (this.handleFixedOffset === null) return
    this.pendingMovePoint = { x: clientX, y: clientY }
    if (this.rafPending) return

    this.rafPending = true
    const run = () => {
      this.rafPending = false
      const pt = this.pendingMovePoint
      this.pendingMovePoint = null
      if (!pt || this.handleFixedOffset === null) return

      const textMap = this.getTextMap()
      const newOffset = resolvePointToOffset(textMap, textMap.container, pt.x, pt.y)
      if (newOffset === null) return

      const fixed = this.handleFixedOffset
      if (newOffset === fixed) {
        // Keep at least 1 character selected so handles don't collapse to 0 width during drag
        const fallbackEnd =
          kind === 'start'
            ? Math.max(0, fixed - 1)
            : Math.min(textMap.charLength, fixed + 1)
        if (fallbackEnd !== fixed) {
          this.setSelectionOffsets(fixed, fallbackEnd, fallbackEnd > fixed ? 'forward' : 'backward', false)
        }
        return
      }

      const direction: SelectionDirection = newOffset >= fixed ? 'forward' : 'backward'
      this.setSelectionOffsets(fixed, newOffset, direction, false)
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run)
    } else {
      run()
    }
  }

  endHandleDrag(): void {
    this.handleFixedOffset = null
    this.pendingMovePoint = null
    this.state.isDraggingHandle = false
    this.state.isSelecting = false
    if (this.state.selection) {
      this.events.emit('selectioncomplete', { ...this.state.selection })
      this.onVisualSync?.()
    }
  }

  nudgeHandle(kind: HandleKind, delta: -1 | 1): void {
    const sel = this.state.selection
    if (!sel) return
    const textMap = this.getTextMap()
    if (kind === 'start') {
      const nextStart = clamp(sel.startOffset + delta, 0, sel.endOffset - 1)
      this.setSelectionOffsets(nextStart, sel.endOffset, 'backward', true)
    } else {
      const nextEnd = clamp(sel.endOffset + delta, sel.startOffset + 1, textMap.charLength)
      this.setSelectionOffsets(sel.startOffset, nextEnd, 'forward', true)
    }
  }

  cancelSelection(): void {
    const hadSelection = this.state.selection !== null || this.state.isSelecting
    this.dragAnchorOffset = null
    this.anchorSelectionRange = null
    this.handleFixedOffset = null
    this.pendingMovePoint = null
    this.state.isSelecting = false
    this.state.isDraggingHandle = false
    this.state.selection = null
    this.state.activeAnnotationId = null
    if (hadSelection) {
      this.events.emit('selectioncancel')
    }
    this.onVisualSync?.()
  }

  clearSelection(): void {
    const hadSelection = this.state.selection !== null || this.state.activeAnnotationId !== null
    this.dragAnchorOffset = null
    this.anchorSelectionRange = null
    this.handleFixedOffset = null
    this.pendingMovePoint = null
    this.state.isSelecting = false
    this.state.isDraggingHandle = false
    this.state.selection = null
    this.state.activeAnnotationId = null
    if (hadSelection) {
      this.events.emit('selectionclear')
    }
    this.onVisualSync?.()
  }
}
