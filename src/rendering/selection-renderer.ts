import {
  getHandleAnchorPoints,
  getSelectionBoundingRect,
  getSelectionClientRects,
} from '../selection/selection-geometry'
import type { SelectionHandles } from '../selection/selection-handles'
import { createRangeFromOffsets } from '../text/range-factory'
import type { TextMap } from '../text/text-map'
import type { TextSelection } from '../types'
import type { OverlayManager } from './overlay-manager'

export class SelectionRenderer {
  private readonly overlayManager: OverlayManager
  private readonly handles: SelectionHandles | null
  private readonly getTextMap: () => TextMap

  constructor(
    overlayManager: OverlayManager,
    handles: SelectionHandles | null,
    getTextMap: () => TextMap,
  ) {
    this.overlayManager = overlayManager
    this.handles = handles
    this.getTextMap = getTextMap
  }

  render(selection: TextSelection | null, showHandles = true): {
    range: Range | null
    rects: DOMRect[]
    boundingRect: DOMRect | null
  } {
    if (!selection || selection.endOffset <= selection.startOffset) {
      this.overlayManager.setSelectionRanges([], [])
      this.handles?.hide()
      return { range: null, rects: [], boundingRect: null }
    }

    const textMap = this.getTextMap()
    const range = createRangeFromOffsets(textMap, selection.startOffset, selection.endOffset)
    if (!range) {
      this.overlayManager.setSelectionRanges([], [])
      this.handles?.hide()
      return { range: null, rects: [], boundingRect: null }
    }

    const rects = getSelectionClientRects(range)
    const boundingRect = getSelectionBoundingRect(rects)
    this.overlayManager.setSelectionRanges([range], rects)

    if (this.handles && showHandles) {
      const anchors = getHandleAnchorPoints(rects)
      const clipRect = this.getEffectiveClipRect()
      this.handles.update(anchors, clipRect)
    } else {
      this.handles?.hide()
    }

    return { range, rects, boundingRect }
  }

  private getEffectiveClipRect(): DOMRect | null {
    const container = this.overlayManager.container
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(container) : null
    if (!style) return null
    if (
      style.overflowY === 'auto' ||
      style.overflowY === 'scroll' ||
      style.overflowY === 'hidden'
    ) {
      return container.getBoundingClientRect()
    }
    return null
  }
}
