import type { TypedEventEmitter } from '../core/events'
import type { EngineState } from '../core/state'
import type { TextMap } from '../text/text-map'
import type {
  AnnotationPersistenceAdapter,
  CreateHighlightOptions,
  CreateNoteOptions,
  HighlightColor,
  TextAnnotation,
  TextAnnotatorEvents,
  UpdateAnnotationPatch,
} from '../types'
import { clamp } from '../utils/dom'
import { buildHighlightAnnotation } from './highlight-manager'
import { buildNoteAnnotation } from './note-manager'

export interface AnnotationManagerOptions {
  state: EngineState
  events: TypedEventEmitter<TextAnnotatorEvents>
  getTextMap: () => TextMap
  defaultColor: HighlightColor
  highlightsEnabled: boolean
  notesEnabled: boolean
  persistence?: AnnotationPersistenceAdapter
}

export class AnnotationManager {
  private readonly state: EngineState
  private readonly events: TypedEventEmitter<TextAnnotatorEvents>
  private readonly getTextMap: () => TextMap
  private readonly defaultColor: HighlightColor
  private readonly highlightsEnabled: boolean
  private readonly notesEnabled: boolean
  private readonly persistence?: AnnotationPersistenceAdapter

  private onVisualSync?: () => void
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private destroyed = false

  constructor(options: AnnotationManagerOptions) {
    this.state = options.state
    this.events = options.events
    this.getTextMap = options.getTextMap
    this.defaultColor = options.defaultColor
    this.highlightsEnabled = options.highlightsEnabled
    this.notesEnabled = options.notesEnabled
    this.persistence = options.persistence
  }

  setVisualSyncCallback(cb: () => void): void {
    this.onVisualSync = cb
  }

  async initFromPersistence(): Promise<void> {
    if (!this.persistence) {
      this.events.emit('annotationsload', this.getAll())
      return
    }
    try {
      const loaded = await this.persistence.load(this.state.passageId)
      if (this.destroyed) return
      this.applyLoadedAnnotations(loaded, false)
      this.events.emit('annotationsload', this.getAll())
    } catch (err) {
      this.events.emit('error', err)
    }
  }

  loadAnnotations(annotations: TextAnnotation[]): void {
    this.applyLoadedAnnotations(annotations, true)
    this.events.emit('annotationsload', this.getAll())
  }

  private applyLoadedAnnotations(annotations: TextAnnotation[], persist: boolean): void {
    this.state.annotations.clear()
    const textMap = this.getTextMap()

    for (const raw of annotations) {
      if (raw.passageId && raw.passageId !== this.state.passageId) continue
      const anchored = this.reanchorAnnotation(raw, textMap)
      this.state.annotations.set(anchored.id, anchored)
    }

    this.onVisualSync?.()
    if (persist) {
      this.scheduleSaveAll()
    }
  }

  reanchorAll(): void {
    const textMap = this.getTextMap()
    for (const [id, ann] of this.state.annotations.entries()) {
      const updated = this.reanchorAnnotation(ann, textMap)
      if (
        updated.startOffset !== ann.startOffset ||
        updated.endOffset !== ann.endOffset
      ) {
        this.state.annotations.set(id, updated)
      }
    }
    this.onVisualSync?.()
  }

  private reanchorAnnotation(ann: TextAnnotation, textMap: TextMap): TextAnnotation {
    const clampedStart = clamp(ann.startOffset, 0, textMap.charLength)
    const clampedEnd = clamp(ann.endOffset, clampedStart, textMap.charLength)
    const sliceAtOffsets = textMap.slice(clampedStart, clampedEnd)

    if (sliceAtOffsets === ann.selectedText || !ann.selectedText) {
      return {
        ...ann,
        passageId: this.state.passageId,
        startOffset: clampedStart,
        endOffset: clampedEnd,
      }
    }

    // Attempt exact quote re-anchoring closest to previous offset
    const full = textMap.normalizedText
    const targetUtf16 = textMap.charOffsetToNormUtf16(clampedStart)
    let bestUtf16 = -1
    let bestDist = Infinity
    let searchFrom = 0

    while (searchFrom <= full.length) {
      const found = full.indexOf(ann.selectedText, searchFrom)
      if (found === -1) break
      const dist = Math.abs(found - targetUtf16)
      if (dist < bestDist) {
        bestDist = dist
        bestUtf16 = found
      }
      searchFrom = found + Math.max(1, ann.selectedText.length)
    }

    if (bestUtf16 !== -1) {
      const startOffset = textMap.normUtf16ToCharOffset(bestUtf16)
      const endOffset = textMap.normUtf16ToCharOffset(bestUtf16 + ann.selectedText.length)
      return {
        ...ann,
        passageId: this.state.passageId,
        startOffset,
        endOffset,
      }
    }

    return { ...ann, passageId: this.state.passageId }
  }

  createHighlight(options: CreateHighlightOptions = {}): TextAnnotation | null {
    if (!this.highlightsEnabled) return null
    const textMap = this.getTextMap()

    const startOffset = options.startOffset ?? this.state.selection?.startOffset
    const endOffset = options.endOffset ?? this.state.selection?.endOffset
    if (startOffset === undefined || endOffset === undefined) return null

    const start = clamp(Math.min(startOffset, endOffset), 0, textMap.charLength)
    const end = clamp(Math.max(startOffset, endOffset), 0, textMap.charLength)
    if (end <= start) return null

    const selectedText = textMap.slice(start, end)
    const color = options.color ?? this.defaultColor

    // If an identical-range highlight already exists, update its color cleanly
    for (const existing of this.state.annotations.values()) {
      if (
        existing.startOffset === start &&
        existing.endOffset === end &&
        existing.type === 'highlight'
      ) {
        return this.updateAnnotation(existing.id, { color })
      }
    }

    const annotation = buildHighlightAnnotation({
      passageId: this.state.passageId,
      startOffset: start,
      endOffset: end,
      selectedText,
      color,
    })

    this.state.annotations.set(annotation.id, annotation)
    this.state.activeAnnotationId = annotation.id
    this.onVisualSync?.()
    this.events.emit('annotationcreate', { ...annotation })
    this.persistCreate(annotation)
    return { ...annotation }
  }

  createNote(note: string, options: CreateNoteOptions = {}): TextAnnotation | null {
    if (!this.notesEnabled) return null
    const trimmed = note.trim()
    if (!trimmed) return null

    if (options.annotationId) {
      return this.updateAnnotation(options.annotationId, {
        note: trimmed,
        type: 'note',
        ...(options.color ? { color: options.color } : {}),
      })
    }

    const textMap = this.getTextMap()
    const startOffset = options.startOffset ?? this.state.selection?.startOffset
    const endOffset = options.endOffset ?? this.state.selection?.endOffset
    if (startOffset === undefined || endOffset === undefined) return null

    const start = clamp(Math.min(startOffset, endOffset), 0, textMap.charLength)
    const end = clamp(Math.max(startOffset, endOffset), 0, textMap.charLength)
    if (end <= start) return null

    const selectedText = textMap.slice(start, end)
    const color = options.color ?? this.defaultColor

    const annotation = buildNoteAnnotation({
      passageId: this.state.passageId,
      startOffset: start,
      endOffset: end,
      selectedText,
      note: trimmed,
      color,
    })

    this.state.annotations.set(annotation.id, annotation)
    this.state.activeAnnotationId = annotation.id
    this.onVisualSync?.()
    this.events.emit('annotationcreate', { ...annotation })
    this.persistCreate(annotation)
    return { ...annotation }
  }

  updateAnnotation(id: string, patch: UpdateAnnotationPatch): TextAnnotation | null {
    const existing = this.state.annotations.get(id)
    if (!existing) return null

    const nextNote =
      patch.note === null
        ? undefined
        : patch.note !== undefined
          ? patch.note.trim() || undefined
          : existing.note

    const nextType =
      patch.type ??
      (patch.note === null
        ? 'highlight'
        : nextNote
          ? 'note'
          : existing.type)

    const updated: TextAnnotation = {
      ...existing,
      color: patch.color ?? existing.color,
      note: nextNote,
      type: nextType,
      updatedAt: new Date().toISOString(),
    }

    this.state.annotations.set(id, updated)
    this.onVisualSync?.()
    this.events.emit('annotationupdate', { ...updated })
    this.persistUpdate(updated)
    return { ...updated }
  }

  removeAnnotation(id: string): boolean {
    const existing = this.state.annotations.get(id)
    if (!existing) return false

    this.state.annotations.delete(id)
    if (this.state.activeAnnotationId === id) {
      this.state.activeAnnotationId = null
    }
    this.onVisualSync?.()
    this.events.emit('annotationremove', { ...existing })
    this.persistDelete(id)
    return true
  }

  getAnnotation(id: string): TextAnnotation | null {
    const found = this.state.annotations.get(id)
    return found ? { ...found } : null
  }

  getAll(): TextAnnotation[] {
    return [...this.state.annotations.values()]
      .sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset)
      .map((item) => ({ ...item }))
  }

  getNotes(): TextAnnotation[] {
    return this.getAll().filter((a) => a.type === 'note' || Boolean(a.note))
  }

  getAnnotationsAtOffset(offset: number): TextAnnotation[] {
    const matches: TextAnnotation[] = []
    for (const ann of this.state.annotations.values()) {
      if (offset >= ann.startOffset && offset < ann.endOffset) {
        matches.push({ ...ann })
      }
    }
    // Innermost (shortest span) first, then most recently updated
    matches.sort((a, b) => {
      const lenA = a.endOffset - a.startOffset
      const lenB = b.endOffset - b.startOffset
      if (lenA !== lenB) return lenA - lenB
      return b.updatedAt.localeCompare(a.updatedAt)
    })
    return matches
  }

  getAnnotationsOverlapping(startOffset: number, endOffset: number): TextAnnotation[] {
    const matches: TextAnnotation[] = []
    for (const ann of this.state.annotations.values()) {
      if (ann.startOffset < endOffset && ann.endOffset > startOffset) {
        matches.push({ ...ann })
      }
    }
    matches.sort((a, b) => a.startOffset - b.startOffset)
    return matches
  }

  private persistCreate(annotation: TextAnnotation): void {
    if (!this.persistence) return
    if (this.persistence.create) {
      Promise.resolve(this.persistence.create(annotation)).catch((e) =>
        this.events.emit('error', e),
      )
      return
    }
    this.scheduleSaveAll()
  }

  private persistUpdate(annotation: TextAnnotation): void {
    if (!this.persistence) return
    if (this.persistence.update) {
      Promise.resolve(this.persistence.update(annotation)).catch((e) =>
        this.events.emit('error', e),
      )
      return
    }
    this.scheduleSaveAll()
  }

  private persistDelete(id: string): void {
    if (!this.persistence) return
    if (this.persistence.delete) {
      Promise.resolve(this.persistence.delete(this.state.passageId, id)).catch((e) =>
        this.events.emit('error', e),
      )
      return
    }
    this.scheduleSaveAll()
  }

  private scheduleSaveAll(): void {
    if (!this.persistence || this.destroyed) return
    if (this.saveTimer !== null) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      if (this.destroyed || !this.persistence) return
      Promise.resolve(this.persistence.save(this.state.passageId, this.getAll())).catch((e) =>
        this.events.emit('error', e),
      )
    }, 50)
  }

  flushPersistence(): void {
    if (this.saveTimer !== null && this.persistence) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
      Promise.resolve(this.persistence.save(this.state.passageId, this.getAll())).catch((e) =>
        this.events.emit('error', e),
      )
    }
  }

  destroy(): void {
    this.flushPersistence()
    this.destroyed = true
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
  }
}
