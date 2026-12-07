export interface HandleAnchorPoints {
  startPoint: { x: number; y: number; height: number }
  endPoint: { x: number; y: number; height: number }
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  if (typeof DOMRect === 'function') {
    return new DOMRect(left, top, width, height)
  }
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON() {
      return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }
    },
  } as DOMRect
}

/**
 * Extracts visible client rects for a Range and merges horizontally adjacent/overlapping
 * fragments on the same visual line.
 */
export function getSelectionClientRects(range: Range): DOMRect[] {
  if (typeof range.getClientRects !== 'function') return []
  const raw = range.getClientRects()
  const filtered: DOMRect[] = []

  for (let i = 0; i < raw.length; i += 1) {
    const r = raw[i]!
    if (r.width >= 0.5 && r.height >= 0.5) {
      filtered.push(r)
    }
  }

  if (filtered.length <= 1) return filtered

  // Sort by vertical center then horizontal start so fragments merge cleanly.
  filtered.sort((a, b) => {
    const lineDiff = a.top - b.top
    if (Math.abs(lineDiff) > 3) return lineDiff
    return a.left - b.left
  })

  const merged: DOMRect[] = []
  let current = filtered[0]!

  for (let i = 1; i < filtered.length; i += 1) {
    const next = filtered[i]!
    const sameLine =
      Math.abs(current.top - next.top) <= 3 &&
      Math.abs(current.bottom - next.bottom) <= 3
    const touches = next.left <= current.right + 1.5

    if (sameLine && touches) {
      const left = Math.min(current.left, next.left)
      const top = Math.min(current.top, next.top)
      const right = Math.max(current.right, next.right)
      const bottom = Math.max(current.bottom, next.bottom)
      current = makeRect(left, top, right - left, bottom - top)
    } else {
      merged.push(current)
      current = next
    }
  }
  merged.push(current)

  return merged
}

export function getSelectionBoundingRect(rects: readonly DOMRect[]): DOMRect | null {
  if (rects.length === 0) return null
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity

  for (const r of rects) {
    if (r.left < left) left = r.left
    if (r.top < top) top = r.top
    if (r.right > right) right = r.right
    if (r.bottom > bottom) bottom = r.bottom
  }

  if (!Number.isFinite(left)) return null
  return makeRect(left, top, right - left, bottom - top)
}

export function getHandleAnchorPoints(rects: readonly DOMRect[]): HandleAnchorPoints | null {
  if (rects.length === 0) return null
  const first = rects[0]!
  const last = rects[rects.length - 1]!
  return {
    startPoint: {
      x: first.left,
      y: first.bottom,
      height: first.height,
    },
    endPoint: {
      x: last.right,
      y: last.bottom,
      height: last.height,
    },
  }
}
