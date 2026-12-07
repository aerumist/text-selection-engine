import { getSelectionClientRects } from '../selection/selection-geometry'
import { createRangeFromOffsets } from '../text/range-factory'
import type { TextMap } from '../text/text-map'
import type { TextAnnotation } from '../types'
import { resolveHighlightColor } from '../utils/styles'
import type { OverlayManager } from './overlay-manager'

export class HighlightRenderer {
  private readonly overlayManager: OverlayManager
  private readonly getTextMap: () => TextMap

  constructor(overlayManager: OverlayManager, getTextMap: () => TextMap) {
    this.overlayManager = overlayManager
    this.getTextMap = getTextMap
  }

  render(annotations: readonly TextAnnotation[], defaultColor = 'yellow'): void {
    const textMap = this.getTextMap()
    const groups = new Map<string, { ranges: Range[]; rects: DOMRect[] }>()
    const noteEntries: Array<{ range: Range; rects: DOMRect[] }> = []

    for (const ann of annotations) {
      if (ann.endOffset <= ann.startOffset) continue
      const range = createRangeFromOffsets(textMap, ann.startOffset, ann.endOffset)
      if (!range) continue

      const rects = this.overlayManager.useCustomHighlight ? [] : getSelectionClientRects(range)
      const color = ann.color ?? defaultColor
      const key = resolveHighlightColor(color).key

      let bucket = groups.get(key)
      if (!bucket) {
        bucket = { ranges: [], rects: [] }
        groups.set(key, bucket)
      }
      bucket.ranges.push(range)
      if (rects.length > 0) {
        bucket.rects.push(...rects)
      }

      if (ann.type === 'note' || (ann.note && ann.note.trim().length > 0)) {
        noteEntries.push({ range, rects })
      }
    }

    this.overlayManager.setHighlightGroups(groups, noteEntries)
  }
}
