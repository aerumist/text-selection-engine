import { clamp } from '../utils/dom'

export interface ViewportBounds {
  left: number
  top: number
  width: number
  height: number
}

export interface ToolbarPosition {
  left: number
  top: number
  placement: 'above' | 'below'
}

export function getVisualViewportBounds(): ViewportBounds {
  if (typeof window === 'undefined') {
    return { left: 0, top: 0, width: 1024, height: 768 }
  }
  const vv = window.visualViewport
  if (vv) {
    return {
      left: vv.offsetLeft,
      top: vv.offsetTop,
      width: vv.width,
      height: vv.height,
    }
  }
  return {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  }
}

export interface ComputeToolbarPositionOptions {
  anchorRect: DOMRect
  toolbarWidth: number
  toolbarHeight: number
  preferredPlacement?: 'above' | 'below'
  gap?: number
  handleClearance?: number
  viewportPadding?: number
  viewport?: ViewportBounds
}

/**
 * Computes viewport-safe fixed coordinates for the floating toolbar so it stays visible
 * on mobile screens (including when soft keyboards shrink visualViewport) and avoids
 * covering selected text or bottom selection handles.
 */
export function computeToolbarPosition(
  options: ComputeToolbarPositionOptions,
): ToolbarPosition {
  const {
    anchorRect,
    toolbarWidth,
    toolbarHeight,
    preferredPlacement = 'above',
    gap = 10,
    handleClearance = 34,
    viewportPadding = 8,
    viewport = getVisualViewportBounds(),
  } = options

  const minX = viewport.left + viewportPadding
  const maxX = Math.max(minX, viewport.left + viewport.width - toolbarWidth - viewportPadding)
  const minY = viewport.top + viewportPadding
  const maxY = Math.max(minY, viewport.top + viewport.height - toolbarHeight - viewportPadding)

  const centeredLeft = anchorRect.left + anchorRect.width / 2 - toolbarWidth / 2
  const left = clamp(centeredLeft, minX, maxX)

  const aboveTop = anchorRect.top - toolbarHeight - gap
  const belowTop = anchorRect.bottom + Math.max(gap, handleClearance)

  const fitsAbove = aboveTop >= minY
  const fitsBelow = belowTop + toolbarHeight <= viewport.top + viewport.height - viewportPadding

  let placement: 'above' | 'below' = preferredPlacement
  let top: number

  if (preferredPlacement === 'above') {
    if (fitsAbove) {
      placement = 'above'
      top = aboveTop
    } else if (fitsBelow) {
      placement = 'below'
      top = belowTop
    } else {
      // Neither side fits cleanly; pick whichever side leaves more room without overlapping if possible
      const spaceAbove = anchorRect.top - minY
      const spaceBelow = viewport.top + viewport.height - viewportPadding - anchorRect.bottom
      if (spaceAbove >= spaceBelow) {
        placement = 'above'
        top = minY
      } else {
        placement = 'below'
        top = clamp(belowTop, minY, maxY)
      }
    }
  } else {
    if (fitsBelow) {
      placement = 'below'
      top = belowTop
    } else if (fitsAbove) {
      placement = 'above'
      top = aboveTop
    } else {
      placement = 'below'
      top = clamp(belowTop, minY, maxY)
    }
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    placement,
  }
}
