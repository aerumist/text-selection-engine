import type { TextMap } from './text-map'

/**
 * Creates a DOM Range corresponding to normalized passage offsets `[startOffset, endOffset)`.
 */
export function createRangeFromOffsets(
  textMap: TextMap,
  startOffset: number,
  endOffset: number,
): Range | null {
  if (typeof document === 'undefined') return null

  const start = Math.max(0, Math.min(startOffset, textMap.charLength))
  const end = Math.max(start, Math.min(endOffset, textMap.charLength))
  if (start === end) return null

  const startPoint = textMap.charOffsetToDomPoint(start, 'start')
  const endPoint = textMap.charOffsetToDomPoint(end, 'end')
  if (!startPoint || !endPoint) return null

  try {
    const range = document.createRange()
    range.setStart(startPoint.node, startPoint.offset)
    range.setEnd(endPoint.node, endPoint.offset)
    return range
  } catch {
    return null
  }
}

/**
 * Creates a collapsed DOM Range at a single normalized passage offset.
 */
export function createCollapsedRangeAtOffset(
  textMap: TextMap,
  offset: number,
  bias: 'start' | 'end' = 'start',
): Range | null {
  if (typeof document === 'undefined') return null
  const clamped = Math.max(0, Math.min(offset, textMap.charLength))
  const point = textMap.charOffsetToDomPoint(clamped, bias)
  if (!point) return null

  try {
    const range = document.createRange()
    range.setStart(point.node, point.offset)
    range.collapse(true)
    return range
  } catch {
    return null
  }
}
