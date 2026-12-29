import { clamp } from '../utils/dom'
import { createRangeFromOffsets } from './range-factory'
import type { TextMap, TextRun } from './text-map'

interface CaretPositionLike {
  offsetNode: Node
  offset: number
}

type DocumentWithCaret = Document & {
  caretPositionFromPoint?: (x: number, y: number) => CaretPositionLike | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

function pointInRect(x: number, y: number, rect: DOMRect, pad = 0): boolean {
  return (
    x >= rect.left - pad &&
    x <= rect.right + pad &&
    y >= rect.top - pad &&
    y <= rect.bottom + pad
  )
}

function getCharacterRect(textMap: TextMap, charOffset: number): DOMRect | null {
  if (charOffset < 0 || charOffset >= textMap.charLength) return null
  const range = createRangeFromOffsets(textMap, charOffset, charOffset + 1)
  if (!range || typeof range.getBoundingClientRect !== 'function') return null
  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return null
  return rect
}

function findNearestOffsetByGeometry(
  textMap: TextMap,
  clientX: number,
  clientY: number,
): number | null {
  const textRuns: TextRun[] = []
  for (const run of textMap.runs) {
    if (run.node !== null && run.charEnd > run.charStart) {
      textRuns.push(run)
    }
  }
  if (textRuns.length === 0) return null

  interface LineCandidate {
    run: TextRun
    rect: DOMRect
    verticalDist: number
    horizontalDist: number
  }

  const candidates: LineCandidate[] = []

  for (const run of textRuns) {
    const range = createRangeFromOffsets(textMap, run.charStart, run.charEnd)
    if (!range || typeof range.getClientRects !== 'function') continue
    const rects = range.getClientRects()
    for (let i = 0; i < rects.length; i += 1) {
      const rect = rects[i]!
      if (rect.width <= 0 && rect.height <= 0) continue
      const verticalDist =
        clientY < rect.top
          ? rect.top - clientY
          : clientY > rect.bottom
            ? clientY - rect.bottom
            : 0
      const horizontalDist =
        clientX < rect.left
          ? rect.left - clientX
          : clientX > rect.right
            ? clientX - rect.right
            : 0
      candidates.push({ run, rect, verticalDist, horizontalDist })
    }
  }

  if (candidates.length === 0) return null

  candidates.sort((a, b) => {
    if (a.verticalDist !== b.verticalDist) return a.verticalDist - b.verticalDist
    return a.horizontalDist - b.horizontalDist
  })

  const best = candidates[0]!
  const run = best.run

  // Binary / linear search within the chosen run for the character closest to clientX on that line.
  const count = run.charEnd - run.charStart
  if (count <= 1) {
    return clientX >= best.rect.left + best.rect.width / 2 ? run.charEnd : run.charStart
  }

  let bestOffset = run.charStart
  let bestScore = Infinity

  for (let offset = run.charStart; offset < run.charEnd; offset += 1) {
    const rect = getCharacterRect(textMap, offset)
    if (!rect) continue
    const vDist =
      clientY < rect.top
        ? rect.top - clientY
        : clientY > rect.bottom
          ? clientY - rect.bottom
          : 0
    // Prefer same visual line
    const midX = rect.left + rect.width / 2
    const hDist = Math.abs(clientX - midX)
    const score = vDist * 1000 + hDist
    if (score < bestScore) {
      bestScore = score
      bestOffset = clientX > midX ? offset + 1 : offset
    }
  }

  return clamp(bestOffset, 0, textMap.charLength)
}

export interface ResolvePointOptions {
  /**
   * When true (e.g. long-press word hit-testing), verify the pointer actually hits text
   * near (clientX, clientY) and adjust caret boundary snaps so tapping the right half of a
   * word's last character picks that character instead of the following space.
   */
  forWordHitTest?: boolean
  /** Maximum distance in CSS pixels for word hit-testing when caret API misses. Default: 12. */
  hitSlop?: number
}

function verifyWordHitOffset(
  textMap: TextMap,
  offset: number,
  clientX: number,
  clientY: number,
  slop: number,
): number | null {
  const rightRect = getCharacterRect(textMap, offset)
  const leftRect = getCharacterRect(textMap, offset - 1)

  if (leftRect && pointInRect(clientX, clientY, leftRect, 2)) {
    return offset - 1
  }
  if (rightRect && pointInRect(clientX, clientY, rightRect, 2)) {
    return offset
  }
  if (leftRect && pointInRect(clientX, clientY, leftRect, slop)) {
    return offset - 1
  }
  if (rightRect && pointInRect(clientX, clientY, rightRect, slop)) {
    return offset
  }
  return null
}

/**
 * Resolves viewport coordinates `(clientX, clientY)` to a normalized `TextMap` character offset.
 */
export function resolvePointToOffset(
  textMap: TextMap,
  container: HTMLElement,
  clientX: number,
  clientY: number,
  options: ResolvePointOptions = {},
): number | null {
  if (typeof document === 'undefined' || textMap.charLength === 0) return null

  const doc = document as DocumentWithCaret
  const containerRect = container.getBoundingClientRect()

  if (options.forWordHitTest) {
    const slop = options.hitSlop ?? 12
    if (!pointInRect(clientX, clientY, containerRect, slop)) {
      return null
    }
  }

  const probeX = options.forWordHitTest
    ? clientX
    : clamp(clientX, containerRect.left + 1, Math.max(containerRect.left + 1, containerRect.right - 1))
  const probeY = options.forWordHitTest
    ? clientY
    : clamp(clientY, containerRect.top + 1, Math.max(containerRect.top + 1, containerRect.bottom - 1))

  let caretNode: Node | null = null
  let caretOffset: number | null = null

  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(probeX, probeY)
    if (pos && container.contains(pos.offsetNode)) {
      caretNode = pos.offsetNode
      caretOffset = textMap.domPointToCharOffset(pos.offsetNode, pos.offset)
    }
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(probeX, probeY)
    if (range && container.contains(range.startContainer)) {
      caretNode = range.startContainer
      caretOffset = textMap.domPointToCharOffset(range.startContainer, range.startOffset)
    }
  }

  // On WebKit under `user-select: none`, caretRangeFromPoint() frequently returns an ancestor
  // Element at offset 0 instead of a Text node. Only accept a non-Text caret hit when the
  // resolved character rect is actually near the pointer; otherwise fall back to geometry.
  if (caretOffset !== null && caretNode !== null && caretNode.nodeType !== Node.TEXT_NODE) {
    const slop = options.hitSlop ?? 12
    const rightRect = getCharacterRect(textMap, caretOffset)
    const leftRect = getCharacterRect(textMap, caretOffset - 1)
    const nearPointer =
      (leftRect !== null && pointInRect(probeX, probeY, leftRect, slop)) ||
      (rightRect !== null && pointInRect(probeX, probeY, rightRect, slop))
    if (!nearPointer) {
      caretOffset = null
    }
  }

  if (caretOffset !== null) {
    if (options.forWordHitTest) {
      return verifyWordHitOffset(textMap, caretOffset, clientX, clientY, options.hitSlop ?? 12)
    }

    return clamp(caretOffset, 0, textMap.charLength)
  }

  if (options.forWordHitTest) {
    // Geometry check with hitSlop
    const candidate = findNearestOffsetByGeometry(textMap, clientX, clientY)
    if (candidate === null) return null
    return verifyWordHitOffset(textMap, candidate, clientX, clientY, options.hitSlop ?? 12)
  }

  return findNearestOffsetByGeometry(textMap, probeX, probeY)
}
