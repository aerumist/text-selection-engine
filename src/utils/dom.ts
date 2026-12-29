const ENGINE_IGNORE_ATTR = 'data-tse-ignore'

const BLOCK_TAG_NAMES = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HGROUP',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
])

const SKIP_ELEMENT_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'SVG',
  'MATH',
])

const INTERACTIVE_SELECTOR =
  'a[href], button, input, textarea, select, option, label, [role="button"], [role="link"], [contenteditable="true"]'

export function isEngineIgnoredNode(node: Node): boolean {
  let current: Node | null = node
  while (current) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      const el = current as Element
      if (el.hasAttribute(ENGINE_IGNORE_ATTR) || SKIP_ELEMENT_TAGS.has(el.tagName)) {
        return true
      }
    }
    current = current.parentNode
  }
  return false
}

export function isSkippedElement(el: Element): boolean {
  return el.hasAttribute(ENGINE_IGNORE_ATTR) || SKIP_ELEMENT_TAGS.has(el.tagName)
}

export function isBlockElement(el: Element): boolean {
  if (BLOCK_TAG_NAMES.has(el.tagName)) {
    return true
  }
  if (typeof getComputedStyle === 'function') {
    const display = getComputedStyle(el).display
    if (
      display === 'block' ||
      display === 'flex' ||
      display === 'grid' ||
      display === 'list-item' ||
      display === 'table' ||
      display === 'table-row' ||
      display === 'table-cell'
    ) {
      return true
    }
  }
  return false
}

export function isInteractiveTarget(target: EventTarget | null, container: HTMLElement): boolean {
  if (!(target instanceof Element)) return false
  if (!container.contains(target)) return false
  const interactive = target.closest(INTERACTIVE_SELECTOR)
  return interactive !== null && container.contains(interactive) && interactive !== container
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  )
}

export function markEngineIgnore<T extends Element>(el: T): T {
  el.setAttribute(ENGINE_IGNORE_ATTR, 'true')
  return el
}

export function getScrollableAncestors(el: HTMLElement): Array<HTMLElement | Window> {
  const result: Array<HTMLElement | Window> = []
  let current: HTMLElement | null = el
  while (current) {
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(current) : null
    if (style) {
      const overflowY = style.overflowY
      const overflowX = style.overflowX
      if (
        overflowY === 'auto' ||
        overflowY === 'scroll' ||
        overflowX === 'auto' ||
        overflowX === 'scroll'
      ) {
        result.push(current)
      }
    }
    current = current.parentElement
  }
  if (typeof window !== 'undefined') {
    result.push(window)
  }
  return result
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Resolves where floating overlay UI (toolbar, selection handles) should mount so it
 * stays visible inside the active fullscreen top layer when an ancestor is fullscreened.
 */
export function resolvePortalTarget(
  container?: HTMLElement,
  explicitTarget?: HTMLElement,
): HTMLElement {
  if (explicitTarget && explicitTarget.isConnected) {
    return explicitTarget
  }
  const fs = typeof document !== 'undefined' ? document.fullscreenElement : null
  if (fs instanceof HTMLElement && (!container || fs.contains(container))) {
    return fs
  }
  return document.body
}
