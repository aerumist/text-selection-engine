import type { HighlightColor, TextAnnotation } from '../types'
import { generateId } from '../utils/id'

export interface HighlightCreateInput {
  passageId: string
  startOffset: number
  endOffset: number
  selectedText: string
  color: HighlightColor
}

export function buildHighlightAnnotation(input: HighlightCreateInput): TextAnnotation {
  const now = new Date().toISOString()
  return {
    id: generateId('hl'),
    passageId: input.passageId,
    startOffset: input.startOffset,
    endOffset: input.endOffset,
    selectedText: input.selectedText,
    type: 'highlight',
    color: input.color,
    createdAt: now,
    updatedAt: now,
  }
}
