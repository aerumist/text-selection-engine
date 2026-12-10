import type { RenderMode } from '../types'
import { markEngineIgnore } from '../utils/dom'
import { ensureCustomHighlightRule, resolveHighlightColor } from '../utils/styles'

type HighlightRegistryLike = Map<string, Highlight>

/**
 * Coordinates CSS Custom Highlight API registration across multiple independent passage instances
 * so one instance clearing or updating its ranges never clobbers another instance's highlights.
 */
class CustomHighlightCoordinator {
  // key -> (instanceId -> Range[])
  private readonly buckets = new Map<string, Map<string, Range[]>>()

  set(key: string, instanceId: string, ranges: Range[], priority = 0): void {
    const cssAny = typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: HighlightRegistryLike }) : null
    if (!cssAny?.highlights || typeof Highlight === 'undefined') return

    let instanceMap = this.buckets.get(key)
    if (!instanceMap) {
      instanceMap = new Map()
      this.buckets.set(key, instanceMap)
    }

    if (ranges.length === 0) {
      instanceMap.delete(instanceId)
    } else {
      instanceMap.set(instanceId, ranges)
    }

    const merged: Range[] = []
    for (const arr of instanceMap.values()) {
      for (const r of arr) merged.push(r)
    }

    if (merged.length === 0) {
      cssAny.highlights.delete(key)
    } else {
      const hl = new Highlight(...merged)
      hl.priority = priority
      cssAny.highlights.set(key, hl)
    }
  }

  clearInstance(instanceId: string): void {
    const cssAny = typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: HighlightRegistryLike }) : null
    for (const [key, instanceMap] of this.buckets.entries()) {
      if (!instanceMap.has(instanceId)) continue
      instanceMap.delete(instanceId)
      if (!cssAny?.highlights || typeof Highlight === 'undefined') continue
      const merged: Range[] = []
      for (const arr of instanceMap.values()) {
        for (const r of arr) merged.push(r)
      }
      if (merged.length === 0) {
        cssAny.highlights.delete(key)
      } else {
        const hl = new Highlight(...merged)
        cssAny.highlights.set(key, hl)
      }
    }
  }
}

const coordinator = new CustomHighlightCoordinator()

export interface OverlayManagerOptions {
  selectionEnabled?: boolean
}

export function supportsCustomHighlightApi(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    'highlights' in CSS &&
    Boolean((CSS as unknown as { highlights?: unknown }).highlights) &&
    typeof Highlight !== 'undefined'
  )
}

/**
 * Detects WebKit engines (Safari, iPadOS/iOS browsers including WKWebView/CriOS, and Playwright WebKit)
 * where `::highlight()` is suppressed inside `user-select: none` containers (WebKit Bug #278455).
 */
export function isWebKitBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/jsdom/i.test(ua)) return false

  const isIOSOrIPadOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
  if (isIOSOrIPadOS) return true

  const hasAppleWebKit = /AppleWebKit\//i.test(ua)
  const isNonWebKitEngine = /Chrome\/|Chromium\/|Edg\/|OPR\/|Android|Firefox\//i.test(ua)
  return hasAppleWebKit && !isNonWebKitEngine
}

function hasUserSelectNone(container: HTMLElement): boolean {
  if (
    container.classList.contains('tse-selectable') ||
    container.classList.contains('custom-selectable')
  ) {
    return true
  }

  const inlineStyle = container.style as CSSStyleDeclaration & { webkitUserSelect?: string }
  if (inlineStyle.userSelect === 'none' || inlineStyle.webkitUserSelect === 'none') {
    return true
  }

  if (typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(container)
    const userSelect =
      computed.userSelect ||
      computed.getPropertyValue('-webkit-user-select') ||
      computed.getPropertyValue('user-select')
    if (userSelect === 'none') {
      return true
    }
  }

  return false
}

export class OverlayManager {
  readonly container: HTMLElement
  readonly instanceId: string
  readonly useCustomHighlight: boolean

  private overlayLayer: HTMLDivElement | null = null
  private highlightBucket: HTMLDivElement | null = null
  private selectionBucket: HTMLDivElement | null = null
  private addedRelativeClass = false
  private readonly registeredHighlightKeys = new Set<string>()

  constructor(
    container: HTMLElement,
    instanceId: string,
    renderMode: RenderMode = 'auto',
    options: OverlayManagerOptions = {},
  ) {
    this.container = container
    this.instanceId = instanceId

    if (renderMode === 'custom-highlight') {
      this.useCustomHighlight = supportsCustomHighlightApi()
    } else if (renderMode === 'overlay') {
      this.useCustomHighlight = false
    } else {
      const userSelectDisabled = options.selectionEnabled === true || hasUserSelectNone(container)
      if (isWebKitBrowser() && userSelectDisabled) {
        this.useCustomHighlight = false
      } else {
        this.useCustomHighlight = supportsCustomHighlightApi()
      }
    }
  }

  private ensureOverlayLayer(): { highlights: HTMLDivElement; selection: HTMLDivElement } {
    if (!this.overlayLayer) {
      if (typeof getComputedStyle === 'function') {
        const pos = getComputedStyle(this.container).position
        if (pos === 'static') {
          this.container.classList.add('tse-host-relative')
          this.addedRelativeClass = true
        }
      }

      const layer = markEngineIgnore(document.createElement('div'))
      layer.className = 'tse-overlay-layer'
      layer.setAttribute('aria-hidden', 'true')

      const highlights = markEngineIgnore(document.createElement('div'))
      const selection = markEngineIgnore(document.createElement('div'))
      layer.append(highlights, selection)

      this.container.appendChild(layer)
      this.overlayLayer = layer
      this.highlightBucket = highlights
      this.selectionBucket = selection
    }

    return {
      highlights: this.highlightBucket!,
      selection: this.selectionBucket!,
    }
  }

  toContainerLocalRect(rect: DOMRect): { left: number; top: number; width: number; height: number } {
    const cRect = this.container.getBoundingClientRect()
    return {
      left: rect.left - cRect.left - this.container.clientLeft + this.container.scrollLeft,
      top: rect.top - cRect.top - this.container.clientTop + this.container.scrollTop,
      width: rect.width,
      height: rect.height,
    }
  }

  setSelectionRanges(ranges: Range[], rects: readonly DOMRect[]): void {
    if (this.useCustomHighlight) {
      this.registeredHighlightKeys.add('tse-selection')
      coordinator.set('tse-selection', this.instanceId, ranges, 10)
      if (this.selectionBucket) this.selectionBucket.replaceChildren()
      return
    }

    const { selection } = this.ensureOverlayLayer()
    const frag = document.createDocumentFragment()
    for (const r of rects) {
      const local = this.toContainerLocalRect(r)
      const div = markEngineIgnore(document.createElement('div'))
      div.className = 'tse-selection-rect'
      div.style.left = `${local.left}px`
      div.style.top = `${local.top}px`
      div.style.width = `${local.width}px`
      div.style.height = `${local.height}px`
      frag.appendChild(div)
    }
    selection.replaceChildren(frag)
  }

  setHighlightGroups(
    groupsByColor: Map<string, { ranges: Range[]; rects: DOMRect[] }>,
    noteEntries: Array<{ range: Range; rects: DOMRect[] }>,
  ): void {
    if (this.useCustomHighlight) {
      // Clear previously used color keys that no longer have ranges
      for (const prevKey of this.registeredHighlightKeys) {
        if (prevKey === 'tse-selection') continue
        if (prevKey === 'tse-note-underline') {
          if (noteEntries.length === 0) {
            coordinator.set(prevKey, this.instanceId, [], 5)
          }
          continue
        }
        const colorName = prevKey.slice('tse-hl-'.length)
        if (!groupsByColor.has(colorName)) {
          coordinator.set(prevKey, this.instanceId, [], 1)
        }
      }

      for (const [color, data] of groupsByColor.entries()) {
        const resolved = resolveHighlightColor(color)
        ensureCustomHighlightRule(color)
        const key = `tse-hl-${resolved.key}`
        this.registeredHighlightKeys.add(key)
        coordinator.set(key, this.instanceId, data.ranges, 1)
      }

      const noteRanges = noteEntries.map((n) => n.range)
      this.registeredHighlightKeys.add('tse-note-underline')
      coordinator.set('tse-note-underline', this.instanceId, noteRanges, 5)

      if (this.highlightBucket) {
        this.highlightBucket.replaceChildren()
      }
      return
    }

    // Overlay fallback rendering
    const { highlights } = this.ensureOverlayLayer()
    const frag = document.createDocumentFragment()

    for (const [color, data] of groupsByColor.entries()) {
      const resolved = resolveHighlightColor(color)
      for (const r of data.rects) {
        const local = this.toContainerLocalRect(r)
        const div = markEngineIgnore(document.createElement('div'))
        div.className = 'tse-highlight-rect'
        div.style.backgroundColor = resolved.overlay
        div.style.left = `${local.left}px`
        div.style.top = `${local.top}px`
        div.style.width = `${local.width}px`
        div.style.height = `${local.height}px`
        frag.appendChild(div)
      }
    }

    for (const entry of noteEntries) {
      for (const r of entry.rects) {
        const local = this.toContainerLocalRect(r)
        const line = markEngineIgnore(document.createElement('div'))
        line.className = 'tse-note-underline'
        line.style.left = `${local.left}px`
        line.style.top = `${local.top + local.height - 1}px`
        line.style.width = `${local.width}px`
        frag.appendChild(line)
      }
      const lastRect = entry.rects[entry.rects.length - 1]
      if (lastRect) {
        const local = this.toContainerLocalRect(lastRect)
        const badge = markEngineIgnore(document.createElement('div'))
        badge.className = 'tse-note-badge'
        badge.textContent = 'N'
        badge.style.left = `${local.left + local.width}px`
        badge.style.top = `${local.top}px`
        frag.appendChild(badge)
      }
    }

    highlights.replaceChildren(frag)
  }

  destroy(): void {
    coordinator.clearInstance(this.instanceId)
    this.registeredHighlightKeys.clear()
    this.overlayLayer?.remove()
    this.overlayLayer = null
    this.highlightBucket = null
    this.selectionBucket = null
    if (this.addedRelativeClass) {
      this.container.classList.remove('tse-host-relative')
      this.addedRelativeClass = false
    }
  }
}
