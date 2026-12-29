import { isEditableTarget, isInteractiveTarget } from '../utils/dom'
import { GestureRecognizer, type GesturePoint } from './gesture-recognizer'

export interface PointerControllerOptions {
  container: HTMLElement
  enabled: boolean
  longPressDuration: number
  movementTolerance: number
  desktopDragSelection: boolean
  doubleClickWordSelection: boolean
  suppressContextMenu: 'touch' | 'always' | 'never'
  onLongPress: (point: GesturePoint) => boolean
  onDragStart: (point: GesturePoint) => void
  onDragMove: (point: GesturePoint) => void
  onDragEnd: (point: GesturePoint) => void
  onDragCancel: () => void
  onDoubleClick: (point: { clientX: number; clientY: number; target: EventTarget | null }) => void
  onTap: (point: GesturePoint, event: PointerEvent) => void
}

export class PointerController {
  private readonly container: HTMLElement
  private readonly suppressContextMenu: 'touch' | 'always' | 'never'
  private readonly recognizer: GestureRecognizer
  private readonly cleanups: Array<() => void> = []
  private enabled: boolean
  private capturedPointerId: number | null = null

  constructor(options: PointerControllerOptions) {
    this.container = options.container
    this.enabled = options.enabled
    this.suppressContextMenu = options.suppressContextMenu

    this.recognizer = new GestureRecognizer({
      longPressDuration: options.longPressDuration,
      movementTolerance: options.movementTolerance,
      desktopDragSelection: options.desktopDragSelection,
      doubleClickWordSelection: options.doubleClickWordSelection,
      onLongPress: options.onLongPress,
      onDragStart: options.onDragStart,
      onDragMove: options.onDragMove,
      onDragEnd: options.onDragEnd,
      onDragCancel: options.onDragCancel,
      onDoubleClick: options.onDoubleClick,
      onTap: options.onTap,
      onTouchSelectingChange: (active) => {
        this.container.classList.toggle('tse-touch-selecting', active)
      },
      onCapturePointer: (pointerId) => {
        this.capturedPointerId = pointerId
        try {
          if (typeof this.container.setPointerCapture === 'function') {
            this.container.setPointerCapture(pointerId)
          }
        } catch {
          // Ignore synthetic pointer events without an active pointerId
        }
      },
      onReleasePointer: (pointerId) => {
        if (this.capturedPointerId === pointerId) {
          this.capturedPointerId = null
        }
        try {
          if (
            typeof this.container.hasPointerCapture === 'function' &&
            this.container.hasPointerCapture(pointerId)
          ) {
            this.container.releasePointerCapture(pointerId)
          }
        } catch {
          // Ignore
        }
      },
    })

    if (this.enabled) {
      this.applySuppressionClasses()
    }
    this.bindEvents()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (enabled) {
      this.applySuppressionClasses()
    } else {
      this.recognizer.cancelActiveGesture()
      this.removeSuppressionClasses()
    }
  }

  private applySuppressionClasses(): void {
    this.container.classList.add('custom-selectable', 'tse-selectable')
  }

  private removeSuppressionClasses(): void {
    this.container.classList.remove('custom-selectable', 'tse-selectable', 'tse-touch-selecting')
  }

  private bindEvents(): void {
    const onPointerDown = (e: PointerEvent) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      // For mouse/pen clicks on buttons/inputs, preserve native control interaction;
      // allow drag/long-press on links while preserving simple clicks on links.
      if (
        (e.pointerType === 'mouse' || e.pointerType === 'pen') &&
        e.target instanceof Element &&
        e.target.closest('button, input, textarea, select, [role="button"]') &&
        this.container.contains(e.target)
      ) {
        return
      }
      this.recognizer.handlePointerDown(e)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!this.enabled) return
      this.recognizer.handlePointerMove(e)
    }

    const onPointerUp = (e: PointerEvent) => {
      if (!this.enabled) return
      this.recognizer.handlePointerUp(e)
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (!this.enabled) return
      this.recognizer.handlePointerCancel(e)
    }

    const onWindowBlur = () => {
      if (!this.enabled) return
      this.recognizer.handleWindowBlur()
    }

    const onLostPointerCapture = (e: PointerEvent) => {
      if (!this.enabled) return
      if (this.capturedPointerId === e.pointerId) {
        this.capturedPointerId = null
        this.recognizer.handleWindowBlur()
      }
    }

    const onDoubleClick = (e: MouseEvent) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      if (
        e.target instanceof Element &&
        e.target.closest('button, input, textarea, select, [role="button"]')
      ) {
        return
      }
      this.recognizer.handleDoubleClick(e)
    }

    const onSelectStart = (e: Event) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
    }

    const onContextMenu = (e: MouseEvent) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      if (this.suppressContextMenu === 'never') return
      if (
        this.suppressContextMenu === 'always' ||
        this.recognizer.wasLastPointerTouch ||
        this.recognizer.isGestureActive
      ) {
        e.preventDefault()
      }
    }

    const onClickCapture = (e: MouseEvent) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      // Suppress synthetic click after long-press or drag selection so links inside text don't navigate
      if (this.recognizer.shouldSuppressClick() && isInteractiveTarget(e.target, this.container)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!this.enabled) return
      // Prevent ancestor scrollers (.exam-scroll) from hijacking an active long-press drag or pen drag
      if (this.recognizer.isGestureActive && e.cancelable) {
        e.preventDefault()
      }
    }

    const onDragStart = (e: DragEvent) => {
      if (!this.enabled) return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
    }

    this.container.addEventListener('pointerdown', onPointerDown)
    this.container.addEventListener('lostpointercapture', onLostPointerCapture)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('blur', onWindowBlur)
    this.container.addEventListener('touchmove', onTouchMove, { passive: false })
    this.container.addEventListener('dragstart', onDragStart)
    this.container.addEventListener('dblclick', onDoubleClick)
    this.container.addEventListener('selectstart', onSelectStart)
    this.container.addEventListener('contextmenu', onContextMenu)
    this.container.addEventListener('click', onClickCapture, true)

    this.cleanups.push(() => {
      this.container.removeEventListener('pointerdown', onPointerDown)
      this.container.removeEventListener('lostpointercapture', onLostPointerCapture)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onWindowBlur)
      this.container.removeEventListener('touchmove', onTouchMove)
      this.container.removeEventListener('dragstart', onDragStart)
      this.container.removeEventListener('dblclick', onDoubleClick)
      this.container.removeEventListener('selectstart', onSelectStart)
      this.container.removeEventListener('contextmenu', onContextMenu)
      this.container.removeEventListener('click', onClickCapture, true)
    })
  }

  destroy(): void {
    this.recognizer.destroy()
    this.removeSuppressionClasses()
    for (const cleanup of this.cleanups) {
      cleanup()
    }
    this.cleanups.length = 0
  }
}
