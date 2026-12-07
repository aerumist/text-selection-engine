import type { HighlightColor, TextAnnotation } from '../types'
import { generateId } from '../utils/id'

export interface NoteCreateInput {
  passageId: string
  startOffset: number
  endOffset: number
  selectedText: string
  note: string
  color: HighlightColor
}

export function buildNoteAnnotation(input: NoteCreateInput): TextAnnotation {
  const now = new Date().toISOString()
  return {
    id: generateId('note'),
    passageId: input.passageId,
    startOffset: input.startOffset,
    endOffset: input.endOffset,
    selectedText: input.selectedText,
    type: 'note',
    color: input.color,
    note: input.note,
    createdAt: now,
    updatedAt: now,
  }
}
