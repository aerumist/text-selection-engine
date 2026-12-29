import { markEngineIgnore, resolvePortalTarget } from '../utils/dom'
import type { HandleAnchorPoints } from './selection-geometry'

export type HandleKind = 'start' | 'end'

export interface SelectionHandlesCallbacks {
  onHandleDragStart: (kind: HandleKind) => void
  onHandleDragMove: (kind: HandleKind, clientX: number, clientY: number) => void
  onHandleDragEnd: (kind: HandleKind) => void
  onHandleNudge?: (kind: HandleKind, delta: -1 | 1) => void
}

export class SelectionHandles {
  private readonly callbacks: SelectionHandlesCallbacks
  private readonly container?: HTMLElement
  private readonly mountTarget?: HTMLElement
  private readonly layer: HTMLDivElement
  private readonly startHandle: HTMLButtonElement
  private readonly endHandle: HTMLButtonElement
  private readonly cleanups: Array<() => void> = []
  private activeKind: HandleKind | null = null
  private activePointerId: number | null = null
  private visible = false
  private destroyed = false

  constructor(
    callbacks: SelectionHandlesCallbacks,
    passageId?: string,
    container?: HTMLElement,
    mountTarget?: HTMLElement,
  ) {
    this.callbacks = callbacks
    this.container = container
    this.mountTarget = mountTarget

    this.layer = markEngineIgnore(document.createElement('div'))
    this.layer.className = 'tse-handles-layer'
    if (passageId) this.layer.setAttribute('data-tse-passage', passageId)
    this.layer.setAttribute('aria-hidden', 'true')
    this.layer.style.display = 'none'

    this.startHandle = this.createHandleButton('start', 'Adjust selection start')
    this.endHandle = this.createHandleButton('end', 'Adjust selection end')

    this.layer.append(this.startHandle, this.endHandle)
    this.syncMountParent()

    const onFullscreenChange = () => this.syncMountParent()
    document.addEventListener('fullscreenchange', onFullscreenChange)
    this.cleanups.push(() => {
      document.removeEventListener('fullscreenchange', onFullscreenChange)
    })

    this.bindHandleEvents(this.startHandle, 'start')
    this.bindHandleEvents(this.endHandle, 'end')
  }

  private syncMountParent(): void {
    if (this.destroyed) return
    const target = resolvePortalTarget(this.container, this.mountTarget)
    if (target && this.layer.parentNode !== target) {
      target.appendChild(this.layer)
    }
  }

  private createHandleButton(kind: HandleKind, label: string): HTMLButtonElement {
    const btn = markEngineIgnore(document.createElement('button'))
    btn.type = 'button'
    btn.className = 'tse-handle'
    btn.setAttribute('data-tse-handle', kind)
    btn.setAttribute('aria-label', label)

    const knob = markEngineIgnore(document.createElement('span'))
    knob.className = 'tse-handle-knob'
    knob.setAttribute('aria-hidden', 'true')
    btn.appendChild(knob)
    return btn
  }

  private bindHandleEvents(handle: HTMLButtonElement, kind: HandleKind): void {
    const onPointerDown = (e: PointerEvent) => {
      if (this.destroyed) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()

      this.activeKind = kind
      this.activePointerId = e.pointerId
      try {
        handle.setPointerCapture(e.pointerId)
      } catch {
        // Ignore if synthetic event lacks active pointerId
      }
      this.callbacks.onHandleDragStart(kind)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (this.destroyed || this.activeKind !== kind || this.activePointerId !== e.pointerId) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      // Adjust target Y slightly above the teardrop finger touchpoint so user's finger doesn't hide text line
      const adjustedY = e.pointerType === 'touch' ? e.clientY - 14 : e.clientY
      this.callbacks.onHandleDragMove(kind, e.clientX, adjustedY)
    }

    const endDrag = (e: PointerEvent) => {
      if (this.destroyed || this.activeKind !== kind || this.activePointerId !== e.pointerId) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      try {
        if (handle.hasPointerCapture(e.pointerId)) {
          handle.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignore
      }
      this.activeKind = null
      this.activePointerId = null
      this.callbacks.onHandleDragEnd(kind)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.callbacks.onHandleNudge) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        this.callbacks.onHandleNudge(kind, -1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        this.callbacks.onHandleNudge(kind, 1)
      }
    }

    const onContextMenu = (e: Event) => {
      e.preventDefault()
    }

    const onTouchStart = (e: TouchEvent) => {
      if (this.destroyed) return
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
    }

    const onTouchMove = (e: TouchEvent) => {
      if (this.destroyed || this.activeKind !== kind) return
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
    }

    handle.addEventListener('pointerdown', onPointerDown)
    handle.addEventListener('pointermove', onPointerMove)
    handle.addEventListener('pointerup', endDrag)
    handle.addEventListener('pointercancel', endDrag)
    handle.addEventListener('touchstart', onTouchStart, { passive: false })
    handle.addEventListener('touchmove', onTouchMove, { passive: false })
    handle.addEventListener('keydown', onKeyDown)
    handle.addEventListener('contextmenu', onContextMenu)

    this.cleanups.push(() => {
      handle.removeEventListener('pointerdown', onPointerDown)
      handle.removeEventListener('pointermove', onPointerMove)
      handle.removeEventListener('pointerup', endDrag)
      handle.removeEventListener('pointercancel', endDrag)
      handle.removeEventListener('touchstart', onTouchStart)
      handle.removeEventListener('touchmove', onTouchMove)
      handle.removeEventListener('keydown', onKeyDown)
      handle.removeEventListener('contextmenu', onContextMenu)
    })
  }

  get isDragging(): boolean {
    return this.activeKind !== null
  }

  containsTarget(target: EventTarget | null): boolean {
    return target instanceof Node && this.layer.contains(target)
  }

  update(anchors: HandleAnchorPoints | null, clipRect?: DOMRect | null): void {
    if (this.destroyed || !anchors) {
      this.hide()
      return
    }

    this.visible = true
    this.layer.style.display = 'block'
    this.layer.setAttribute('aria-hidden', 'false')

    this.positionHandle(this.startHandle, anchors.startPoint.x, anchors.startPoint.y, clipRect)
    this.positionHandle(this.endHandle, anchors.endPoint.x, anchors.endPoint.y, clipRect)
  }

  private positionHandle(
    handle: HTMLButtonElement,
    x: number,
    y: number,
    clipRect?: DOMRect | null,
  ): void {
    if (clipRect) {
      const outside =
        y < clipRect.top - 8 ||
        y > clipRect.bottom + 8 ||
        x < clipRect.left - 8 ||
        x > clipRect.right + 8
      if (outside) {
        handle.style.visibility = 'hidden'
        return
      }
    }
    handle.style.visibility = 'visible'
    // Center 44px hit-area horizontally around x, and place teardrop top right below line bottom y.
    const left = Math.round(x - 22)
    const top = Math.round(y - 2)
    handle.style.transform = `translate3d(${left}px, ${top}px, 0)`
  }

  hide(): void {
    if (!this.visible && this.layer.style.display === 'none') return
    this.visible = false
    this.layer.style.display = 'none'
    this.layer.setAttribute('aria-hidden', 'true')
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    for (const cleanup of this.cleanups) {
      cleanup()
    }
    this.cleanups.length = 0
    this.layer.remove()
  }
}
