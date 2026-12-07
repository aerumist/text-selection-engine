import type { TextAnnotation, TextSelection } from '../types'

export interface EngineState {
  passageId: string
  selection: TextSelection | null
  isSelecting: boolean
  isDraggingHandle: boolean
  activeAnnotationId: string | null
  annotations: Map<string, TextAnnotation>
}

export function createEngineState(passageId: string): EngineState {
  return {
    passageId,
    selection: null,
    isSelecting: false,
    isDraggingHandle: false,
    activeAnnotationId: null,
    annotations: new Map(),
  }
}

export function selectionsEqual(a: TextSelection | null, b: TextSelection | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.passageId === b.passageId &&
    a.startOffset === b.startOffset &&
    a.endOffset === b.endOffset &&
    a.direction === b.direction &&
    a.selectedText === b.selectedText
  )
}
