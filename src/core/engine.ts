import { AnnotationManager } from '../annotations/annotation-manager'
import { HighlightRenderer } from '../rendering/highlight-renderer'
import { OverlayManager } from '../rendering/overlay-manager'
import { SelectionRenderer } from '../rendering/selection-renderer'
import { PointerController } from '../selection/pointer-controller'
import { getSelectionBoundingRect, getSelectionClientRects } from '../selection/selection-geometry'
import { SelectionHandles } from '../selection/selection-handles'
import { SelectionManager } from '../selection/selection-manager'
import { resolvePointToOffset } from '../text/position-mapper'
import { createRangeFromOffsets } from '../text/range-factory'
import { buildTextMap, type TextMap } from '../text/text-map'
import { ToolbarController } from '../toolbar/toolbar-controller'
import type {
  CreateHighlightOptions,
  CreateNoteOptions,
  HighlightColor,
  SelectionDirection,
  TextAnnotation,
  TextAnnotator,
  TextAnnotatorEvents,
  TextAnnotatorOptions,
  TextSelection,
  ToolbarRenderContext,
  UpdateAnnotationPatch,
} from '../types'
import { getScrollableAncestors, isInteractiveTarget } from '../utils/dom'
import { generateId } from '../utils/id'
import { acquireEngineStyles } from '../utils/styles'
import { TypedEventEmitter } from './events'
import { LifecycleManager } from './lifecycle'
import { createEngineState } from './state'

const DEFAULT_COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink', 'purple']

class TextAnnotatorImpl implements TextAnnotator {
  readonly passageId: string
  readonly container: HTMLElement
  readonly ready: Promise<void>

  private readonly instanceId = generateId('inst')
  private readonly options: TextAnnotatorOptions
  private readonly events = new TypedEventEmitter<TextAnnotatorEvents>()
  private readonly state: ReturnType<typeof createEngineState>
  private readonly releaseStyles: () => void

  private readonly overlayManager: OverlayManager
  private readonly handles: SelectionHandles | null
  private readonly selectionManager: SelectionManager
  private readonly selectionRenderer: SelectionRenderer
  private readonly annotationManager: AnnotationManager
  private readonly highlightRenderer: HighlightRenderer
  private readonly toolbarController: ToolbarController | null
  private readonly pointerController: PointerController
  private readonly lifecycle: LifecycleManager

  private cachedTextMap: TextMap | null = null
  private destroyed = false
  private autoScrollRafId: number | null = null
  private autoScrollTarget: { clientX: number; clientY: number } | null = null

  constructor(options: TextAnnotatorOptions) {
    if (!options?.container) {
      throw new Error('createTextAnnotator requires a valid DOM container element.')
    }
    if (!options.passageId) {
      throw new Error('createTextAnnotator requires a non-empty passageId.')
    }

    this.options = options
    this.container = options.container
    this.passageId = options.passageId
    this.state = createEngineState(options.passageId)
    this.releaseStyles = acquireEngineStyles()

    this.bindOptionCallbacks()

    const selCfg = options.selection ?? {}
    const annCfg = options.annotations ?? {}
    const tbCfg = options.toolbar ?? {}

    const selectionEnabled = selCfg.enabled ?? true
    const annotationsEnabled = annCfg.enabled ?? true
    const highlightsEnabled = annotationsEnabled && (annCfg.highlights ?? true)
    const notesEnabled = annotationsEnabled && (annCfg.notes ?? true)
    const defaultColor = annCfg.defaultColor ?? 'yellow'
    const colors = annCfg.colors ?? DEFAULT_COLORS
    const draggableHandles = selectionEnabled && (selCfg.draggableHandles ?? true)

    const getTextMap = (): TextMap => {
      if (!this.cachedTextMap) {
        this.cachedTextMap = buildTextMap(this.container, selCfg.locale)
      }
      return this.cachedTextMap
    }

    this.overlayManager = new OverlayManager(
      this.container,
      this.instanceId,
      options.renderMode ?? 'auto',
      { selectionEnabled },
    )

    this.selectionManager = new SelectionManager({
      state: this.state,
      events: this.events,
      getTextMap,
      selectWordsOnLongPress: selCfg.selectWordsOnLongPress ?? true,
    })

    this.handles = draggableHandles
      ? new SelectionHandles(
          {
            onHandleDragStart: (kind) => {
              this.toolbarController?.hide()
              this.selectionManager.startHandleDrag(kind)
            },
            onHandleDragMove: (kind, clientX, clientY) => {
              this.selectionManager.moveHandleDrag(kind, clientX, clientY)
              this.updateAutoScroll(clientX, clientY)
            },
            onHandleDragEnd: () => {
              this.stopAutoScroll()
              this.selectionManager.endHandleDrag()
              this.syncToolbar()
            },
            onHandleNudge: (kind, delta) => {
              this.selectionManager.nudgeHandle(kind, delta)
              this.syncToolbar()
            },
          },
          this.passageId,
          this.container,
          tbCfg.mountTarget,
        )
      : null

    this.selectionRenderer = new SelectionRenderer(
      this.overlayManager,
      this.handles,
      getTextMap,
    )

    this.annotationManager = new AnnotationManager({
      state: this.state,
      events: this.events,
      getTextMap,
      defaultColor,
      highlightsEnabled,
      notesEnabled,
      persistence: annCfg.persistence,
    })

    this.highlightRenderer = new HighlightRenderer(this.overlayManager, getTextMap)

    const toolbarActive = (tbCfg.enabled ?? true) || Boolean(tbCfg.onShow)
    this.toolbarController = toolbarActive
      ? new ToolbarController({
          container: this.container,
          passageId: this.passageId,
          config: tbCfg,
          highlightsEnabled,
          notesEnabled,
          colors,
          getContext: () => this.buildToolbarContext(colors, defaultColor),
          onOutsideDismiss: () => {
            this.clearSelection()
          },
        })
      : null

    this.selectionManager.setVisualSyncCallback(() => {
      this.syncSelectionVisuals()
    })

    this.annotationManager.setVisualSyncCallback(() => {
      this.syncAnnotationVisuals()
    })

    this.pointerController = new PointerController({
      container: this.container,
      enabled: selectionEnabled,
      longPressDuration: selCfg.longPressDuration ?? 400,
      movementTolerance: selCfg.movementTolerance ?? 10,
      desktopDragSelection: selCfg.desktopDragSelection ?? true,
      doubleClickWordSelection: selCfg.doubleClickWordSelection ?? true,
      suppressContextMenu: selCfg.suppressContextMenu ?? 'touch',
      onLongPress: (point) => {
        if (this.destroyed) return false
        const selected = this.selectionManager.selectWordAtPoint(point.clientX, point.clientY, true)
        if (selected) {
          this.syncToolbar()
          return true
        }
        return false
      },
      onDragStart: (point) => {
        if (this.destroyed) return
        this.toolbarController?.hide()
        if (point.fromLongPress) {
          this.selectionManager.startDragFromSelection(point.clientX, point.clientY)
        } else {
          this.selectionManager.startDragAtPoint(point.clientX, point.clientY)
        }
      },
      onDragMove: (point) => {
        if (this.destroyed) return
        this.selectionManager.extendDragToPoint(point.clientX, point.clientY)
      },
      onDragEnd: (point) => {
        if (this.destroyed) return
        this.selectionManager.finishDrag(point.clientX, point.clientY)
        this.syncToolbar()
      },
      onDragCancel: () => {
        if (this.destroyed) return
        this.stopAutoScroll()
        this.selectionManager.cancelSelection()
        this.toolbarController?.hide()
      },
      onDoubleClick: (point) => {
        if (this.destroyed) return
        const selected = this.selectionManager.selectWordAtPointAlways(
          point.clientX,
          point.clientY,
        )
        if (selected) {
          this.syncToolbar()
        }
      },
      onTap: (point, event) => {
        if (this.destroyed) return
        this.handleContainerTap(point.clientX, point.clientY, event)
      },
    })

    this.lifecycle = new LifecycleManager(
      this.container,
      {
        onDomMutated: () => {
          this.cachedTextMap = null
          this.annotationManager.reanchorAll()
          this.syncSelectionVisuals()
          this.syncToolbarPositionOnly()
        },
        onLayoutChange: () => {
          this.syncAllVisuals()
          this.syncToolbarPositionOnly()
        },
        onScroll: () => {
          this.syncAllVisuals()
          this.syncToolbarPositionOnly()
        },
      },
      options.observeMutations ?? true,
    )

    // Initial text index + persistence load
    getTextMap()
    this.ready = this.annotationManager.initFromPersistence()
  }

  private bindOptionCallbacks(): void {
    const o = this.options
    if (o.onSelectionStart) this.events.on('selectionstart', o.onSelectionStart)
    if (o.onSelectionChange) this.events.on('selectionchange', o.onSelectionChange)
    if (o.onSelectionComplete) this.events.on('selectioncomplete', o.onSelectionComplete)
    if (o.onSelectionClear) this.events.on('selectionclear', o.onSelectionClear)
    if (o.onSelectionCancel) this.events.on('selectioncancel', o.onSelectionCancel)
    if (o.onAnnotationCreate) this.events.on('annotationcreate', o.onAnnotationCreate)
    if (o.onAnnotationUpdate) this.events.on('annotationupdate', o.onAnnotationUpdate)
    if (o.onAnnotationRemove) this.events.on('annotationremove', o.onAnnotationRemove)
    if (o.onAnnotationsLoad) this.events.on('annotationsload', o.onAnnotationsLoad)
    if (o.onAnnotationTap) this.events.on('annotationtap', o.onAnnotationTap)
    if (o.onError) this.events.on('error', o.onError)
  }

  private handleContainerTap(clientX: number, clientY: number, event: PointerEvent): void {
    // Preserve normal clicks on links/buttons inside passage when not selecting
    if (isInteractiveTarget(event.target, this.container)) {
      if (this.state.selection) {
        this.clearSelection()
      }
      return
    }

    const textMap = this.getOrBuildTextMap()
    const offset = resolvePointToOffset(textMap, this.container, clientX, clientY, {
      forWordHitTest: true,
    })

    if (offset !== null) {
      const hits = this.annotationManager.getAnnotationsAtOffset(offset)
      if (hits.length > 0) {
        const targetAnn = hits[0]!
        this.selectionManager.setSelectionOffsets(
          targetAnn.startOffset,
          targetAnn.endOffset,
          'forward',
          false,
        )
        this.state.activeAnnotationId = targetAnn.id
        this.events.emit('annotationtap', { ...targetAnn }, event)
        this.syncToolbar()
        return
      }
    }

    if (this.state.selection || this.toolbarController?.isVisible) {
      this.clearSelection()
    }
  }

  private getOrBuildTextMap(): TextMap {
    if (!this.cachedTextMap) {
      this.cachedTextMap = buildTextMap(this.container, this.options.selection?.locale)
    }
    return this.cachedTextMap
  }

  private buildToolbarContext(
    colors: HighlightColor[],
    defaultColor: HighlightColor,
  ): ToolbarRenderContext {
    const sel = this.getSelection()
    const activeAnnotation = this.state.activeAnnotationId
      ? this.annotationManager.getAnnotation(this.state.activeAnnotationId)
      : null
    const annotationsAtSelection = sel
      ? this.annotationManager.getAnnotationsOverlapping(sel.startOffset, sel.endOffset)
      : []

    const resolvedActive =
      activeAnnotation ??
      (sel
        ? annotationsAtSelection.find(
            (a) => a.startOffset === sel.startOffset && a.endOffset === sel.endOffset,
          ) ?? null
        : null)

    if (resolvedActive) {
      this.state.activeAnnotationId = resolvedActive.id
    }

    return {
      selection: sel,
      activeAnnotation: resolvedActive,
      annotationsAtSelection,
      colors,
      actions: {
        highlight: (color) => this.createHighlight({ color: color ?? defaultColor }),
        setColor: (color) => {
          if (resolvedActive) {
            this.updateAnnotation(resolvedActive.id, { color })
          } else {
            this.createHighlight({ color })
          }
        },
        addOrEditNote: (note, color) => {
          if (resolvedActive) {
            return this.updateAnnotation(resolvedActive.id, {
              note,
              type: 'note',
              ...(color ? { color } : {}),
            })
          }
          return this.createNote(note, { color: color ?? defaultColor })
        },
        removeAnnotation: (id) => {
          const targetId = id ?? resolvedActive?.id
          if (!targetId) return false
          return this.removeAnnotation(targetId)
        },
        clearSelection: () => {
          this.clearSelection()
        },
      },
    }
  }

  private syncSelectionVisuals(): void {
    if (this.destroyed) return
    const showHandles = !this.state.isSelecting || this.state.isDraggingHandle
    this.selectionRenderer.render(this.state.selection, showHandles)
  }

  private syncAnnotationVisuals(): void {
    if (this.destroyed) return
    this.highlightRenderer.render(
      this.annotationManager.getAll(),
      this.options.annotations?.defaultColor ?? 'yellow',
    )
  }

  private syncAllVisuals(): void {
    this.syncAnnotationVisuals()
    this.syncSelectionVisuals()
  }

  private getSelectionAnchorRect(): DOMRect | null {
    const sel = this.state.selection
    if (!sel) return null
    const range = createRangeFromOffsets(this.getOrBuildTextMap(), sel.startOffset, sel.endOffset)
    if (!range) return null
    const rects = getSelectionClientRects(range)
    return getSelectionBoundingRect(rects)
  }

  private syncToolbar(): void {
    if (!this.toolbarController || this.destroyed) return
    if (this.state.isDraggingHandle || (this.state.isSelecting && !this.state.selection)) {
      return
    }
    const rect = this.getSelectionAnchorRect()
    if (!rect) {
      this.toolbarController.hide()
      return
    }
    this.toolbarController.show(rect)
  }

  private syncToolbarPositionOnly(): void {
    if (!this.toolbarController || !this.toolbarController.isVisible || this.destroyed) return
    const rect = this.getSelectionAnchorRect()
    if (!rect) {
      this.toolbarController.hide()
      return
    }
    this.toolbarController.reposition(rect)
  }

  private updateAutoScroll(clientX: number, clientY: number): void {
    this.autoScrollTarget = { clientX, clientY }
    if (this.autoScrollRafId !== null) return

    const step = () => {
      this.autoScrollRafId = null
      if (this.destroyed || !this.state.isDraggingHandle || !this.autoScrollTarget) {
        return
      }
      const { clientY: y } = this.autoScrollTarget
      const edge = 44
      let deltaY = 0
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800
      if (y < edge) {
        deltaY = -Math.ceil(((edge - y) / edge) * 10)
      } else if (y > vh - edge) {
        deltaY = Math.ceil(((y - (vh - edge)) / edge) * 10)
      }

      if (deltaY !== 0 && typeof window !== 'undefined') {
        const scrollables = getScrollableAncestors(this.container)
        let scrolled = false
        for (const target of scrollables) {
          if (target === window) {
            const docEl = document.documentElement
            const canScrollY = docEl && docEl.scrollHeight > window.innerHeight
            if (canScrollY && typeof window.scrollBy === 'function') {
              window.scrollBy(0, deltaY)
              scrolled = true
              break
            }
          } else if (target instanceof HTMLElement && target.scrollHeight > target.clientHeight) {
            const before = target.scrollTop
            target.scrollTop += deltaY
            if (target.scrollTop !== before) {
              scrolled = true
              break
            }
          }
        }
        if (scrolled) {
          this.syncAllVisuals()
        }
        if (typeof requestAnimationFrame === 'function') {
          this.autoScrollRafId = requestAnimationFrame(step)
        }
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      this.autoScrollRafId = requestAnimationFrame(step)
    }
  }

  private stopAutoScroll(): void {
    this.autoScrollTarget = null
    if (this.autoScrollRafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.autoScrollRafId)
      }
      this.autoScrollRafId = null
    }
  }

  // Public API

  getSelection(): TextSelection | null {
    return this.selectionManager.getSelection()
  }

  setSelection(
    startOffset: number,
    endOffset: number,
    direction: SelectionDirection = 'forward',
  ): TextSelection | null {
    if (this.destroyed) return null
    const sel = this.selectionManager.setSelectionOffsets(startOffset, endOffset, direction, true)
    this.syncToolbar()
    return sel
  }

  clearSelection(): void {
    if (this.destroyed) return
    this.toolbarController?.hide()
    this.selectionManager.clearSelection()
  }

  createHighlight(options?: CreateHighlightOptions): TextAnnotation | null {
    if (this.destroyed) return null
    return this.annotationManager.createHighlight(options)
  }

  createNote(note: string, options?: CreateNoteOptions): TextAnnotation | null {
    if (this.destroyed) return null
    return this.annotationManager.createNote(note, options)
  }

  updateAnnotation(id: string, patch: UpdateAnnotationPatch): TextAnnotation | null {
    if (this.destroyed) return null
    return this.annotationManager.updateAnnotation(id, patch)
  }

  removeAnnotation(id: string): boolean {
    if (this.destroyed) return false
    const removed = this.annotationManager.removeAnnotation(id)
    if (removed && this.state.activeAnnotationId === null) {
      this.toolbarController?.hide()
    }
    return removed
  }

  getAnnotation(id: string): TextAnnotation | null {
    return this.annotationManager.getAnnotation(id)
  }

  getAnnotations(): TextAnnotation[] {
    return this.annotationManager.getAll()
  }

  getNotes(): TextAnnotation[] {
    return this.annotationManager.getNotes()
  }

  getAnnotationsAtOffset(offset: number): TextAnnotation[] {
    return this.annotationManager.getAnnotationsAtOffset(offset)
  }

  loadAnnotations(annotations: TextAnnotation[]): void {
    if (this.destroyed) return
    this.annotationManager.loadAnnotations(annotations)
  }

  refresh(): void {
    if (this.destroyed) return
    this.cachedTextMap = null
    this.getOrBuildTextMap()
    this.annotationManager.reanchorAll()
    this.syncAllVisuals()
    this.syncToolbarPositionOnly()
  }

  getNormalizedText(): string {
    return this.getOrBuildTextMap().normalizedText
  }

  on<K extends keyof TextAnnotatorEvents>(
    event: K,
    listener: TextAnnotatorEvents[K],
  ): () => void {
    return this.events.on(event, listener)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.stopAutoScroll()
    this.lifecycle.destroy()
    this.pointerController.destroy()
    this.toolbarController?.destroy()
    this.handles?.destroy()
    this.overlayManager.destroy()
    this.annotationManager.destroy()
    this.events.clear()
    this.cachedTextMap = null
    this.releaseStyles()
  }
}

export function createTextAnnotator(options: TextAnnotatorOptions): TextAnnotator {
  return new TextAnnotatorImpl(options)
}
