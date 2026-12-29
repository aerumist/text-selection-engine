import type { TextMap } from './text-map'

export interface WordBoundary {
  startOffset: number
  endOffset: number
  text: string
}

interface WordSegmentUtf16 {
  utf16Start: number
  utf16End: number
  isWordLike: boolean
}

const wordSegmenterCache = new Map<string, Intl.Segmenter>()
const wordSegmentsCache = new WeakMap<TextMap, WordSegmentUtf16[]>()

function getWordSegmenter(locale?: string): Intl.Segmenter | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null
  }
  const key = locale ?? '__default__'
  let segmenter = wordSegmenterCache.get(key)
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: 'word' })
    wordSegmenterCache.set(key, segmenter)
  }
  return segmenter
}

const UNICODE_WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu

function segmentWordsFallback(text: string): WordSegmentUtf16[] {
  const segments: WordSegmentUtf16[] = []
  let lastIndex = 0
  UNICODE_WORD_RE.lastIndex = 0

  let match = UNICODE_WORD_RE.exec(text)
  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({
        utf16Start: lastIndex,
        utf16End: match.index,
        isWordLike: false,
      })
    }
    segments.push({
      utf16Start: match.index,
      utf16End: match.index + match[0].length,
      isWordLike: true,
    })
    lastIndex = match.index + match[0].length
    match = UNICODE_WORD_RE.exec(text)
  }

  if (lastIndex < text.length) {
    segments.push({
      utf16Start: lastIndex,
      utf16End: text.length,
      isWordLike: false,
    })
  }

  return segments
}

function getWordSegments(textMap: TextMap): WordSegmentUtf16[] {
  let cached = wordSegmentsCache.get(textMap)
  if (cached) return cached

  const text = textMap.normalizedText
  const segmenter = getWordSegmenter(textMap.locale)

  if (segmenter) {
    cached = []
    for (const seg of segmenter.segment(text)) {
      cached.push({
        utf16Start: seg.index,
        utf16End: seg.index + seg.segment.length,
        isWordLike: Boolean(seg.isWordLike),
      })
    }
  } else {
    cached = segmentWordsFallback(text)
  }

  wordSegmentsCache.set(textMap, cached)
  return cached
}

function findSegmentIndex(segments: WordSegmentUtf16[], utf16Offset: number): number {
  let lo = 0
  let hi = segments.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const seg = segments[mid]!
    if (utf16Offset < seg.utf16Start) {
      hi = mid - 1
    } else if (utf16Offset >= seg.utf16End) {
      lo = mid + 1
    } else {
      return mid
    }
  }
  return -1
}

export interface WordBoundaryOptions {
  /**
   * When charOffset sits right on a boundary after a word (e.g. start of trailing space or punctuation),
   * snap to that adjacent word. Default: false.
   */
  snapToAdjacentWord?: boolean
}

export function getWordBoundaryAtOffset(
  textMap: TextMap,
  charOffset: number,
  options: WordBoundaryOptions = {},
): WordBoundary | null {
  if (textMap.charLength === 0) return null

  const clampedChar = Math.max(0, Math.min(charOffset, textMap.charLength))
  const segments = getWordSegments(textMap)
  if (segments.length === 0) return null

  const utf16Offset = textMap.charOffsetToNormUtf16(
    clampedChar === textMap.charLength ? textMap.charLength - 1 : clampedChar,
  )

  const idx = findSegmentIndex(segments, utf16Offset)
  if (idx === -1) return null

  let target = segments[idx]!
  if (!target.isWordLike) {
    if (!options.snapToAdjacentWord) {
      return null
    }
    const segText = textMap.normalizedText.slice(target.utf16Start, target.utf16End)
    const prev = idx > 0 ? segments[idx - 1] : undefined
    const next = idx + 1 < segments.length ? segments[idx + 1] : undefined
    const prevWord = prev?.isWordLike ? prev : undefined
    const nextWord = next?.isWordLike ? next : undefined

    if (prevWord && nextWord) {
      // Pick whichever adjacent word boundary is closer; prefer prev on tie / start of separator.
      const distPrev = utf16Offset - target.utf16Start
      const distNext = target.utf16End - 1 - utf16Offset
      target = distNext < distPrev ? nextWord : prevWord
    } else if (prevWord && (!/^\s+$/.test(segText) || !segText.includes('\n'))) {
      target = prevWord
    } else if (nextWord && (!/^\s+$/.test(segText) || !segText.includes('\n'))) {
      target = nextWord
    } else {
      return null
    }
  }

  const startOffset = textMap.normUtf16ToCharOffset(target.utf16Start)
  const endOffset = textMap.normUtf16ToCharOffset(target.utf16End)
  if (endOffset <= startOffset) return null

  return {
    startOffset,
    endOffset,
    text: textMap.slice(startOffset, endOffset),
  }
}

export function getParagraphBoundaryAtOffset(
  textMap: TextMap,
  charOffset: number,
): WordBoundary | null {
  if (textMap.charLength === 0) return null
  const clamped = Math.max(0, Math.min(charOffset, textMap.charLength - 1))
  const utf16 = textMap.charOffsetToNormUtf16(clamped)
  const text = textMap.normalizedText

  let paraStartUtf16 = text.lastIndexOf('\n', utf16)
  paraStartUtf16 = paraStartUtf16 === -1 ? 0 : paraStartUtf16 + 1

  let paraEndUtf16 = text.indexOf('\n', utf16)
  if (paraEndUtf16 === -1) paraEndUtf16 = text.length

  const startOffset = textMap.normUtf16ToCharOffset(paraStartUtf16)
  const endOffset = textMap.normUtf16ToCharOffset(paraEndUtf16)
  if (endOffset <= startOffset) return null

  return {
    startOffset,
    endOffset,
    text: textMap.slice(startOffset, endOffset),
  }
}
