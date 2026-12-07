export interface GesturePoint {
  clientX: number
  clientY: number
  pointerId: number
  pointerType: string
  target: EventTarget | null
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

const MOUSE_DRAG_THRESHOLD_PX = 4

export class GestureRecognizer {
  private readonly options: GestureRecognizerOptions
  private activePointerId: number | null = null
  private activePointerType = ''
  private startX = 0
  private startY = 0
  private startTarget: EventTarget | null = null
  private longPressTimer: ReturnType<typeof setTimeout> | null = null
  private longPressFired = false
  private mouseDragging = false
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
    return this.longPressFired || this.mouseDragging
  }

  shouldSuppressClick(): boolean {
    return Date.now() <= this.suppressClickUntil
  }

  handlePointerDown(e: PointerEvent): void {
    // Only primary button for mouse
    if (e.pointerType === 'mouse' && e.button !== 0) return

    this.lastPointerTypeWasTouch = e.pointerType !== 'mouse'

    // Reject multi-touch (e.g. pinch-zoom)
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) {
      this.cancelActiveGesture()
      return
    }

    this.resetGestureState()
    this.activePointerId = e.pointerId
    this.activePointerType = e.pointerType || 'mouse'
    this.startX = e.clientX
    this.startY = e.clientY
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
          this.suppressClickUntil = Date.now() + 600
        }
      }, this.options.longPressDuration)
    }
  }

  handlePointerMove(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId || this.cancelled) return

    const dx = e.clientX - this.startX
    const dy = e.clientY - this.startY
    const distance = Math.hypot(dx, dy)

    if (this.activePointerType !== 'mouse') {
      if (!this.longPressFired && this.longPressTimer !== null) {
        if (distance > this.options.movementTolerance) {
          // User is scrolling; cancel pending long-press without blocking scroll.
          this.clearLongPressTimer()
          this.cancelled = true
        }
      }
      return
    }

    // Mouse drag selection
    if (!this.options.desktopDragSelection) return

    if (!this.mouseDragging) {
      if (distance >= MOUSE_DRAG_THRESHOLD_PX) {
        this.mouseDragging = true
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
    const wasDragging = this.mouseDragging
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
      this.resetGestureState()
      return
    }

    if (wasDragging) {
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
    const hadActive = this.mouseDragging || this.longPressFired
    this.clearLongPressTimer()
    this.cancelled = true
    this.activePointerId = null
    this.mouseDragging = false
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

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer)
      this.longPressTimer = null
    }
  }

  private resetGestureState(): void {
    this.clearLongPressTimer()
    this.longPressFired = false
    this.mouseDragging = false
    this.cancelled = false
    this.startTarget = null
  }
}
