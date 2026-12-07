export interface GraphemeCluster {
  text: string
  utf16Start: number
  utf16End: number
}

const ASCII_PRINTABLE_AND_LF_TAB_RE = /^[\x20-\x7E\n\t]*$/

const graphemeSegmenterCache = new Map<string, Intl.Segmenter>()

function getGraphemeSegmenter(locale?: string): Intl.Segmenter | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null
  }
  const key = locale ?? '__default__'
  let segmenter = graphemeSegmenterCache.get(key)
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: 'grapheme' })
    graphemeSegmenterCache.set(key, segmenter)
  }
  return segmenter
}

/**
 * Splits a string into user-visible grapheme clusters with exact UTF-16 code unit spans.
 * Falls back to Unicode code-point iteration when Intl.Segmenter is unavailable so surrogate
 * pairs are never split.
 */
export function segmentGraphemes(text: string, locale?: string): GraphemeCluster[] {
  if (text.length === 0) return []

  if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) {
    const out: GraphemeCluster[] = new Array(text.length)
    for (let i = 0; i < text.length; i += 1) {
      out[i] = { text: text[i]!, utf16Start: i, utf16End: i + 1 }
    }
    return out
  }

  const segmenter = getGraphemeSegmenter(locale)
  if (segmenter) {
    const out: GraphemeCluster[] = []
    for (const seg of segmenter.segment(text)) {
      out.push({
        text: seg.segment,
        utf16Start: seg.index,
        utf16End: seg.index + seg.segment.length,
      })
    }
    return out
  }

  const out: GraphemeCluster[] = []
  let utf16Index = 0
  for (const cp of text) {
    const len = cp.length
    out.push({
      text: cp,
      utf16Start: utf16Index,
      utf16End: utf16Index + len,
    })
    utf16Index += len
  }
  return out
}

export function isAsciiSingleUnitText(text: string): boolean {
  return ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)
}

export function sliceByGrapheme(text: string, start: number, end?: number, locale?: string): string {
  if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) {
    return text.slice(start, end)
  }
  const clusters = segmentGraphemes(text, locale)
  const s = Math.max(0, start)
  const e = end === undefined ? clusters.length : Math.min(clusters.length, Math.max(s, end))
  if (s >= e) return ''
  const utf16Start = clusters[s]!.utf16Start
  const utf16End = clusters[e - 1]!.utf16End
  return text.slice(utf16Start, utf16End)
}

export function countGraphemes(text: string, locale?: string): number {
  if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) {
    return text.length
  }
  return segmentGraphemes(text, locale).length
}
