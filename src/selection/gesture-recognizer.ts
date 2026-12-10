export interface GesturePoint {
  clientX: number
  clientY: number
  pointerId: number
  pointerType: string
  target: EventTarget | null
  fromLongPress?: boolean
}

export interface GestureRecognizerOptions {
  longPressDuration: number
  movementTolerance: number
  desktopDragSelection: boolean
  doubleClickWordSelection: boolean
  onLongPress: (point: GesturePoint) => boolean
  onDragStart: (point: GesturePoint) => void
  onDragMove: (point: GesturePoint) => void
  onDragEnd: (point: GesturePoint) => void
  onDragCancel: () => void
  onDoubleClick: (point: { clientX: number; clientY: number; target: EventTarget | null }) => void
  onTap: (point: GesturePoint, event: PointerEvent) => void
}

const DRAG_THRESHOLD_PX = 4
const LONG_PRESS_DRAG_THRESHOLD_PX = 8

export class GestureRecognizer {
  private readonly options: GestureRecognizerOptions
  private activePointerId: number | null = null
  private activePointerType = ''
  private startX = 0
  private startY = 0
  private lastX = 0
  private lastY = 0
  private dragRefX = 0
  private dragRefY = 0
  private startTarget: EventTarget | null = null
  private longPressTimer: ReturnType<typeof setTimeout> | null = null
  private longPressFired = false
  private pointerDragging = false
  private touchDragging = false
  private cancelled = false
  private suppressClickUntil = 0
  private lastPointerTypeWasTouch = false

  constructor(options: GestureRecognizerOptions) {
    this.options = options
  }

  get wasLastPointerTouch(): boolean {
    return this.lastPointerTypeWasTouch
  }

  get isGestureActive(): boolean {
    return this.longPressFired || this.pointerDragging || this.touchDragging
  }

  shouldSuppressClick(): boolean {
    return Date.now() <= this.suppressClickUntil
  }

  handlePointerDown(e: PointerEvent): void {
    // Only primary button for mouse
    if (e.pointerType === 'mouse' && e.button !== 0) return

    this.lastPointerTypeWasTouch = e.pointerType !== 'mouse'

    // Reject multi-touch (e.g. pinch-zoom) while preserving an already-completed long-press selection
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) {
      if (this.longPressFired) {
        this.finishInterruptedGesture(e)
      } else {
        this.cancelActiveGesture()
      }
      return
    }

    this.resetGestureState()
    this.activePointerId = e.pointerId
    this.activePointerType = e.pointerType || 'mouse'
    this.startX = e.clientX
    this.startY = e.clientY
    this.lastX = e.clientX
    this.lastY = e.clientY
    this.dragRefX = e.clientX
    this.dragRefY = e.clientY
    this.startTarget = e.target

    if (this.activePointerType !== 'mouse') {
      const point: GesturePoint = {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: this.activePointerType,
        target: e.target,
      }
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null
        if (this.cancelled || this.activePointerId !== point.pointerId) return
        const selected = this.options.onLongPress(point)
        if (selected) {
          this.longPressFired = true
          this.dragRefX = this.lastX
          this.dragRefY = this.lastY
          this.suppressClickUntil = Date.now() + 600
        }
      }, this.options.longPressDuration)
    }
  }

  handlePointerMove(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId || this.cancelled) return

    this.lastX = e.clientX
    this.lastY = e.clientY

    if (this.longPressFired) {
      this.handlePostLongPressMove(e)
      return
    }

    const dx = e.clientX - this.startX
    const dy = e.clientY - this.startY
    const distance = Math.hypot(dx, dy)

    if (this.activePointerType === 'touch') {
      if (this.longPressTimer !== null && distance > this.options.movementTolerance) {
        // User is scrolling; cancel pending long-press without blocking scroll.
        this.clearLongPressTimer()
        this.cancelled = true
      }
      return
    }

    // Mouse or stylus/Apple Pencil ('pen') drag selection
    if (this.activePointerType === 'mouse' && !this.options.desktopDragSelection) return

    if (!this.pointerDragging) {
      if (distance >= DRAG_THRESHOLD_PX) {
        this.clearLongPressTimer()
        this.pointerDragging = true
        this.suppressClickUntil = Date.now() + 300
        this.options.onDragStart({
          clientX: this.startX,
          clientY: this.startY,
          pointerId: e.pointerId,
          pointerType: this.activePointerType,
          target: this.startTarget,
        })
        this.options.onDragMove({
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType: this.activePointerType,
          target: e.target,
        })
      }
    } else {
      this.options.onDragMove({
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: this.activePointerType,
        target: e.target,
      })
    }
  }

  handlePointerUp(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return

    const wasLongPress = this.longPressFired
    const wasPointerDragging = this.pointerDragging
    const wasTouchDragging = this.touchDragging
    const wasCancelled = this.cancelled
    const pointerType = this.activePointerType

    this.clearLongPressTimer()
    this.activePointerId = null

    if (wasCancelled) {
      this.resetGestureState()
      return
    }

    if (wasLongPress) {
      this.suppressClickUntil = Date.now() + 450
      if (wasTouchDragging) {
        this.options.onDragEnd({
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType,
          target: e.target,
        })
      }
      this.resetGestureState()
      return
    }

    if (wasPointerDragging) {
      this.suppressClickUntil = Date.now() + 250
      this.options.onDragEnd({
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType,
        target: e.target,
      })
      this.resetGestureState()
      return
    }

    // Simple tap / click (if within movement tolerance)
    const dist = Math.hypot(e.clientX - this.startX, e.clientY - this.startY)
    if (dist <= this.options.movementTolerance) {
      this.options.onTap(
        {
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType,
          target: e.target,
        },
        e,
      )
    }

    this.resetGestureState()
  }

  handlePointerCancel(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId) return
    // On iPadOS/iOS WKWebView, pointercancel often fires after long-press (~450ms) due to
    // system gesture/scroll arbitration while the finger is down. Never erase an already-active
    // long-press selection on pointercancel.
    if (this.longPressFired) {
      this.finishInterruptedGesture(e)
      return
    }
    this.cancelActiveGesture()
  }

  handleDoubleClick(e: MouseEvent): void {
    if (!this.options.doubleClickWordSelection) return
    this.options.onDoubleClick({
      clientX: e.clientX,
      clientY: e.clientY,
      target: e.target,
    })
  }

  cancelActiveGesture(): void {
    const hadActive = this.pointerDragging || this.touchDragging || this.longPressFired
    this.clearLongPressTimer()
    this.cancelled = true
    this.activePointerId = null
    this.pointerDragging = false
    this.touchDragging = false
    this.longPressFired = false
    if (hadActive) {
      this.options.onDragCancel()
    }
  }

  destroy(): void {
    this.clearLongPressTimer()
    this.activePointerId = null
    this.resetGestureState()
  }

  private handlePostLongPressMove(e: PointerEvent): void {
    const distance = Math.hypot(e.clientX - this.dragRefX, e.clientY - this.dragRefY)
    if (!this.touchDragging) {
      if (distance >= LONG_PRESS_DRAG_THRESHOLD_PX) {
        this.touchDragging = true
        this.suppressClickUntil = Date.now() + 600
        this.options.onDragStart({
          clientX: this.dragRefX,
          clientY: this.dragRefY,
          pointerId: e.pointerId,
          pointerType: this.activePointerType,
          target: this.startTarget,
          fromLongPress: true,
        })
        this.options.onDragMove({
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType: this.activePointerType,
          target: e.target,
        })
      }
    } else {
      this.options.onDragMove({
        clientX: e.clientX,
        clientY: e.clientY,
        pointerId: e.pointerId,
        pointerType: this.activePointerType,
        target: e.target,
      })
    }
  }

  private finishInterruptedGesture(e: PointerEvent): void {
    const wasTouchDragging = this.touchDragging
    const pointerType = this.activePointerType
    const pointerId = this.activePointerId ?? e.pointerId
    this.clearLongPressTimer()
    this.activePointerId = null
    this.longPressFired = false
    this.touchDragging = false
    this.pointerDragging = false
    this.cancelled = true
    this.suppressClickUntil = Date.now() + 450
    if (wasTouchDragging) {
      this.options.onDragEnd({
        clientX: this.lastX,
        clientY: this.lastY,
        pointerId,
        pointerType,
        target: e.target,
      })
    }
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer)
      this.longPressTimer = null
    }
  }

  private resetGestureState(): void {
    this.clearLongPressTimer()
    this.longPressFired = false
    this.pointerDragging = false
    this.touchDragging = false
    this.cancelled = false
    this.startTarget = null
  }
}
