import { getScrollableAncestors } from '../utils/dom'

export interface LifecycleCallbacks {
  onDomMutated: () => void
  onLayoutChange: () => void
  onScroll: () => void
}

export class LifecycleManager {
  private readonly container: HTMLElement
  private readonly callbacks: LifecycleCallbacks
  private readonly cleanups: Array<() => void> = []
  private mutationObserver: MutationObserver | null = null
  private resizeObserver: ResizeObserver | null = null
  private mutationRafId: number | null = null
  private layoutRafId: number | null = null
  private scrollRafId: number | null = null
  private destroyed = false

  constructor(
    container: HTMLElement,
    callbacks: LifecycleCallbacks,
    observeMutations = true,
  ) {
    this.container = container
    this.callbacks = callbacks

    if (observeMutations && typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver((records) => {
        if (this.destroyed) return
        // Ignore mutations inside engine-owned overlay nodes
        const relevant = records.some((record) => !this.isIgnoredMutation(record.target))
        if (!relevant) return
        this.scheduleMutation()
      })
      this.mutationObserver.observe(container, {
        childList: true,
        characterData: true,
        subtree: true,
      })
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.destroyed) this.scheduleLayout()
      })
      this.resizeObserver.observe(container)
    }

    if (typeof window !== 'undefined') {
      const onResize = () => this.scheduleLayout()
      window.addEventListener('resize', onResize, { passive: true })
      this.cleanups.push(() => window.removeEventListener('resize', onResize))

      if (window.visualViewport) {
        const vv = window.visualViewport
        vv.addEventListener('resize', onResize, { passive: true })
        vv.addEventListener('scroll', this.onScrollHandler, { passive: true })
        this.cleanups.push(() => {
          vv.removeEventListener('resize', onResize)
          vv.removeEventListener('scroll', this.onScrollHandler)
        })
      }
    }

    for (const target of getScrollableAncestors(container)) {
      target.addEventListener('scroll', this.onScrollHandler, { passive: true })
      this.cleanups.push(() => target.removeEventListener('scroll', this.onScrollHandler))
    }
  }

  addCleanup(fn: () => void): void {
    if (this.destroyed) {
      fn()
      return
    }
    this.cleanups.push(fn)
  }

  private readonly onScrollHandler = (): void => {
    if (this.destroyed) return
    if (this.scrollRafId !== null) return
    this.scrollRafId = this.raf(() => {
      this.scrollRafId = null
      if (!this.destroyed) this.callbacks.onScroll()
    })
  }

  private scheduleMutation(): void {
    if (this.mutationRafId !== null) return
    this.mutationRafId = this.raf(() => {
      this.mutationRafId = null
      if (!this.destroyed) this.callbacks.onDomMutated()
    })
  }

  private scheduleLayout(): void {
    if (this.layoutRafId !== null) return
    this.layoutRafId = this.raf(() => {
      this.layoutRafId = null
      if (!this.destroyed) this.callbacks.onLayoutChange()
    })
  }

  private raf(fn: () => void): number {
    if (typeof requestAnimationFrame === 'function') {
      return requestAnimationFrame(fn)
    }
    return setTimeout(fn, 16) as unknown as number
  }

  private cancelRaf(id: number | null): void {
    if (id === null) return
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(id)
    } else {
      clearTimeout(id)
    }
  }

  private isIgnoredMutation(node: Node): boolean {
    let cur: Node | null = node
    while (cur && cur !== this.container) {
      if (cur.nodeType === Node.ELEMENT_NODE && (cur as Element).hasAttribute('data-tse-ignore')) {
        return true
      }
      cur = cur.parentNode
    }
    return false
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true

    this.cancelRaf(this.mutationRafId)
    this.cancelRaf(this.layoutRafId)
    this.cancelRaf(this.scrollRafId)
    this.mutationRafId = null
    this.layoutRafId = null
    this.scrollRafId = null

    this.mutationObserver?.disconnect()
    this.mutationObserver = null
    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    for (let i = this.cleanups.length - 1; i >= 0; i -= 1) {
      this.cleanups[i]!()
    }
    this.cleanups.length = 0
  }
}
