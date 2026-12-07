import { isAsciiSingleUnitText, segmentGraphemes } from '../utils/unicode'
import { collectTextTokens } from './text-node-index'

export interface DomPoint {
  node: Node
  offset: number
}

export interface TextRun {
  charStart: number
  charEnd: number
  utf16NormStart: number
  utf16NormEnd: number
  node: Text | null
  nodeUtf16Start: number
  nodeUtf16End: number
  /**
   * Present when graphemes in this run do not map 1:1 to UTF-16 units inside `node.data`
   * (e.g. surrogate pairs, combining marks, or collapsed whitespace).
   * Length is `charEnd - charStart + 1`.
   */
  graphemeNodeUtf16Offsets: number[] | null
  /**
   * Present when graphemes in this run do not map 1:1 to UTF-16 units inside `normalizedText`.
   * Length is `charEnd - charStart + 1`.
   */
  graphemeNormUtf16Offsets: number[] | null
  anchorElement?: Element
}

const HTML_WS_RE = /^[ \t\n\r\f]+$/

export class TextMap {
  readonly container: HTMLElement
  readonly locale?: string
  readonly normalizedText: string
  readonly charLength: number
  readonly runs: readonly TextRun[]
  readonly textNodes: readonly Text[]

  private readonly nodeRunsMap: Map<Text, TextRun[]>
  private readonly normUtf16ByChar: number[] | null
  private readonly isAsciiNormalized: boolean

  constructor(
    container: HTMLElement,
    normalizedText: string,
    charLength: number,
    runs: TextRun[],
    textNodes: Text[],
    nodeRunsMap: Map<Text, TextRun[]>,
    locale?: string,
  ) {
    this.container = container
    this.locale = locale
    this.normalizedText = normalizedText
    this.charLength = charLength
    this.runs = runs
    this.textNodes = textNodes
    this.nodeRunsMap = nodeRunsMap
    this.isAsciiNormalized = isAsciiSingleUnitText(normalizedText)

    if (this.isAsciiNormalized) {
      this.normUtf16ByChar = null
    } else {
      const table = new Array<number>(charLength + 1)
      let idx = 0
      for (const run of runs) {
        const count = run.charEnd - run.charStart
        if (run.graphemeNormUtf16Offsets) {
          for (let i = 0; i < count; i += 1) {
            table[idx] = run.graphemeNormUtf16Offsets[i]!
            idx += 1
          }
        } else {
          for (let i = 0; i < count; i += 1) {
            table[idx] = run.utf16NormStart + i
            idx += 1
          }
        }
      }
      table[charLength] = normalizedText.length
      this.normUtf16ByChar = table
    }
  }

  charOffsetToNormUtf16(charOffset: number): number {
    const clamped = Math.max(0, Math.min(charOffset, this.charLength))
    if (!this.normUtf16ByChar) return clamped
    return this.normUtf16ByChar[clamped] ?? this.normalizedText.length
  }

  normUtf16ToCharOffset(utf16Offset: number): number {
    const clamped = Math.max(0, Math.min(utf16Offset, this.normalizedText.length))
    if (!this.normUtf16ByChar) return clamped

    // Binary search in monotonic normUtf16ByChar table.
    const table = this.normUtf16ByChar
    let lo = 0
    let hi = this.charLength
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1
      if (table[mid]! <= clamped) {
        lo = mid
      } else {
        hi = mid - 1
      }
    }
    return lo
  }

  slice(startOffset: number, endOffset: number): string {
    const start = Math.max(0, Math.min(startOffset, this.charLength))
    const end = Math.max(start, Math.min(endOffset, this.charLength))
    if (start === end) return ''
    return this.normalizedText.slice(
      this.charOffsetToNormUtf16(start),
      this.charOffsetToNormUtf16(end),
    )
  }

  charOffsetToDomPoint(charOffset: number, bias: 'start' | 'end' = 'start'): DomPoint | null {
    const clamped = Math.max(0, Math.min(charOffset, this.charLength))
    if (this.runs.length === 0) {
      return { node: this.container, offset: 0 }
    }

    if (bias === 'start') {
      // Find first text run covering >= clamped, or ending at > clamped.
      const runIdx = this.findRunIndexAtOrAfter(clamped)
      for (let i = runIdx; i < this.runs.length; i += 1) {
        const run = this.runs[i]!
        if (run.node !== null) {
          const offset = Math.max(run.charStart, Math.min(clamped, run.charEnd))
          return {
            node: run.node,
            offset: this.getNodeUtf16OffsetInRun(run, offset - run.charStart),
          }
        }
      }
      // Fallback backwards to last text run
      for (let i = Math.min(runIdx, this.runs.length - 1); i >= 0; i -= 1) {
        const run = this.runs[i]!
        if (run.node !== null) {
          return { node: run.node, offset: run.nodeUtf16End }
        }
      }
    } else {
      // bias === 'end': prefer ending on a text run whose charEnd >= clamped
      const runIdx = this.findRunIndexForEnd(clamped)
      for (let i = runIdx; i >= 0; i -= 1) {
        const run = this.runs[i]!
        if (run.node !== null) {
          const offset = Math.max(run.charStart, Math.min(clamped, run.charEnd))
          return {
            node: run.node,
            offset: this.getNodeUtf16OffsetInRun(run, offset - run.charStart),
          }
        }
      }
      // Fallback forwards
      for (let i = Math.max(0, runIdx); i < this.runs.length; i += 1) {
        const run = this.runs[i]!
        if (run.node !== null) {
          return { node: run.node, offset: run.nodeUtf16Start }
        }
      }
    }

    return { node: this.container, offset: 0 }
  }

  domPointToCharOffset(node: Node, utf16Offset: number): number | null {
    if (node.nodeType === Node.TEXT_NODE) {
      const runs = this.nodeRunsMap.get(node as Text)
      if (!runs || runs.length === 0) {
        return this.findNearestCharOffsetForUnindexedNode(node)
      }

      if (utf16Offset <= runs[0]!.nodeUtf16Start) {
        return runs[0]!.charStart
      }
      const last = runs[runs.length - 1]!
      if (utf16Offset >= last.nodeUtf16End) {
        return last.charEnd
      }

      for (let i = 0; i < runs.length; i += 1) {
        const run = runs[i]!
        if (utf16Offset >= run.nodeUtf16Start && utf16Offset <= run.nodeUtf16End) {
          if (!run.graphemeNodeUtf16Offsets) {
            return run.charStart + (utf16Offset - run.nodeUtf16Start)
          }
          const offsets = run.graphemeNodeUtf16Offsets
          let bestIdx = 0
          let bestDist = Infinity
          for (let j = 0; j < offsets.length; j += 1) {
            const dist = Math.abs(offsets[j]! - utf16Offset)
            if (dist < bestDist) {
              bestDist = dist
              bestIdx = j
            } else if (offsets[j]! > utf16Offset) {
              break
            }
          }
          return run.charStart + bestIdx
        }
        // Gap between runs (rare)
        const next = runs[i + 1]
        if (next && utf16Offset > run.nodeUtf16End && utf16Offset < next.nodeUtf16Start) {
          return run.charEnd
        }
      }
      return last.charEnd
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      return this.elementPointToCharOffset(node as Element, utf16Offset)
    }

    return null
  }

  private getNodeUtf16OffsetInRun(run: TextRun, localCharIdx: number): number {
    const count = run.charEnd - run.charStart
    const clamped = Math.max(0, Math.min(localCharIdx, count))
    if (!run.graphemeNodeUtf16Offsets) {
      return run.nodeUtf16Start + clamped
    }
    return run.graphemeNodeUtf16Offsets[clamped] ?? run.nodeUtf16End
  }

  private findRunIndexAtOrAfter(charOffset: number): number {
    let lo = 0
    let hi = this.runs.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.runs[mid]!.charEnd <= charOffset) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    return lo
  }

  private findRunIndexForEnd(charOffset: number): number {
    if (charOffset <= 0) return 0
    let lo = 0
    let hi = this.runs.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.runs[mid]!.charEnd < charOffset) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    return lo
  }

  private elementPointToCharOffset(element: Element, childIndex: number): number | null {
    if (this.runs.length === 0) return 0
    const child = element.childNodes[childIndex] ?? null
    const referenceNode: Node = child ?? element
    const afterEnd = child === null

    for (const run of this.runs) {
      if (!run.node) continue
      const pos = referenceNode.compareDocumentPosition(run.node)
      if (pos === 0 || (pos & Node.DOCUMENT_POSITION_CONTAINED_BY) !== 0) {
        return afterEnd ? run.charEnd : run.charStart
      }
      if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
        return afterEnd ? run.charStart : run.charStart
      }
    }

    return this.charLength
  }

  private findNearestCharOffsetForUnindexedNode(node: Node): number | null {
    for (const run of this.runs) {
      if (!run.node) continue
      const pos = node.compareDocumentPosition(run.node)
      if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
        return run.charStart
      }
    }
    return this.charLength
  }
}

interface PendingSpace {
  node: Text
  nodeUtf16Start: number
  nodeUtf16End: number
}

export function buildTextMap(container: HTMLElement, locale?: string): TextMap {
  const tokens = collectTextTokens(container)

  const runs: TextRun[] = []
  const textNodes: Text[] = []
  const nodeRunsMap = new Map<Text, TextRun[]>()
  const textChunks: string[] = []

  let charCursor = 0
  let normUtf16Cursor = 0
  let hasContent = false
  let pendingBlockBreak = false
  let pendingSpace: PendingSpace | null = null
  let lastEmittedWasBreak = false
  let lastEmittedWasSpace = false

  const pushRun = (run: TextRun, chunk: string) => {
    runs.push(run)
    textChunks.push(chunk)
    charCursor = run.charEnd
    normUtf16Cursor = run.utf16NormEnd
    if (run.node) {
      let arr = nodeRunsMap.get(run.node)
      if (!arr) {
        arr = []
        nodeRunsMap.set(run.node, arr)
      }
      arr.push(run)
    }
  }

  const flushPendingBreak = (anchorElement?: Element) => {
    if (!pendingBlockBreak || !hasContent || lastEmittedWasBreak) {
      pendingBlockBreak = false
      return
    }
    pendingBlockBreak = false
    pendingSpace = null
    const run: TextRun = {
      charStart: charCursor,
      charEnd: charCursor + 1,
      utf16NormStart: normUtf16Cursor,
      utf16NormEnd: normUtf16Cursor + 1,
      node: null,
      nodeUtf16Start: 0,
      nodeUtf16End: 0,
      graphemeNodeUtf16Offsets: null,
      graphemeNormUtf16Offsets: null,
      anchorElement,
    }
    pushRun(run, '\n')
    lastEmittedWasBreak = true
    lastEmittedWasSpace = false
  }

  const flushPendingSpace = () => {
    if (!pendingSpace) return
    const ps = pendingSpace
    pendingSpace = null
    if (!hasContent || lastEmittedWasBreak || lastEmittedWasSpace) return

    const run: TextRun = {
      charStart: charCursor,
      charEnd: charCursor + 1,
      utf16NormStart: normUtf16Cursor,
      utf16NormEnd: normUtf16Cursor + 1,
      node: ps.node,
      nodeUtf16Start: ps.nodeUtf16Start,
      nodeUtf16End: ps.nodeUtf16End,
      graphemeNodeUtf16Offsets:
        ps.nodeUtf16End - ps.nodeUtf16Start === 1 ? null : [ps.nodeUtf16Start, ps.nodeUtf16End],
      graphemeNormUtf16Offsets: null,
    }
    pushRun(run, ' ')
    lastEmittedWasSpace = true
    lastEmittedWasBreak = false
  }

  for (const token of tokens) {
    if (token.kind === 'block-break') {
      pendingSpace = null
      if (hasContent && !lastEmittedWasBreak) {
        pendingBlockBreak = true
      }
      continue
    }

    if (token.kind === 'br') {
      pendingSpace = null
      if (hasContent) {
        pendingBlockBreak = false
        const run: TextRun = {
          charStart: charCursor,
          charEnd: charCursor + 1,
          utf16NormStart: normUtf16Cursor,
          utf16NormEnd: normUtf16Cursor + 1,
          node: null,
          nodeUtf16Start: 0,
          nodeUtf16End: 0,
          graphemeNodeUtf16Offsets: null,
          graphemeNormUtf16Offsets: null,
          anchorElement: token.element,
        }
        pushRun(run, '\n')
        lastEmittedWasBreak = true
        lastEmittedWasSpace = false
      }
      continue
    }

    // token.kind === 'text'
    const { node, preformatted } = token
    const raw = node.data
    if (raw.length === 0) continue

    textNodes.push(node)

    if (preformatted) {
      flushPendingBreak()
      flushPendingSpace()
      const normalizedPre = raw.replace(/\r\n?/g, '\n')
      const clusters = segmentGraphemes(normalizedPre, locale)
      if (clusters.length === 0) continue

      const ascii = isAsciiSingleUnitText(raw) && !raw.includes('\r')
      const graphemeNormUtf16Offsets = ascii
        ? null
        : [...clusters.map((c) => normUtf16Cursor + c.utf16Start), normUtf16Cursor + normalizedPre.length]

      // Map preformatted graphemes to raw offsets (handling \r\n if any)
      let graphemeNodeUtf16Offsets: number[] | null = null
      if (!ascii) {
        const rawClusters = segmentGraphemes(raw, locale)
        if (rawClusters.length === clusters.length) {
          graphemeNodeUtf16Offsets = [
            ...rawClusters.map((c) => c.utf16Start),
            raw.length,
          ]
        }
      }

      const run: TextRun = {
        charStart: charCursor,
        charEnd: charCursor + clusters.length,
        utf16NormStart: normUtf16Cursor,
        utf16NormEnd: normUtf16Cursor + normalizedPre.length,
        node,
        nodeUtf16Start: 0,
        nodeUtf16End: raw.length,
        graphemeNodeUtf16Offsets,
        graphemeNormUtf16Offsets,
      }
      pushRun(run, normalizedPre)
      hasContent = true
      const lastChar = normalizedPre[normalizedPre.length - 1]
      lastEmittedWasBreak = lastChar === '\n'
      lastEmittedWasSpace = lastChar === ' ' || lastChar === '\t'
      continue
    }

    // Normal HTML whitespace collapsing: split into whitespace vs non-whitespace spans.
    let i = 0
    while (i < raw.length) {
      const ch = raw[i]!
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
        const wsStart = i
        i += 1
        while (i < raw.length) {
          const c = raw[i]!
          if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') {
            i += 1
          } else {
            break
          }
        }
        if (hasContent && !pendingBlockBreak && !lastEmittedWasBreak && !lastEmittedWasSpace) {
          if (!pendingSpace) {
            pendingSpace = { node, nodeUtf16Start: wsStart, nodeUtf16End: i }
          }
        }
        continue
      }

      // Non-whitespace segment
      const segStart = i
      i += 1
      while (i < raw.length) {
        const c = raw[i]!
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') {
          break
        }
        i += 1
      }

      flushPendingBreak()
      flushPendingSpace()

      const segText = raw.slice(segStart, i)
      if (HTML_WS_RE.test(segText)) continue

      if (isAsciiSingleUnitText(segText)) {
        const len = segText.length
        const run: TextRun = {
          charStart: charCursor,
          charEnd: charCursor + len,
          utf16NormStart: normUtf16Cursor,
          utf16NormEnd: normUtf16Cursor + len,
          node,
          nodeUtf16Start: segStart,
          nodeUtf16End: i,
          graphemeNodeUtf16Offsets: null,
          graphemeNormUtf16Offsets: null,
        }
        pushRun(run, segText)
      } else {
        const clusters = segmentGraphemes(segText, locale)
        const nodeOffsets = new Array<number>(clusters.length + 1)
        const normOffsets = new Array<number>(clusters.length + 1)
        for (let k = 0; k < clusters.length; k += 1) {
          nodeOffsets[k] = segStart + clusters[k]!.utf16Start
          normOffsets[k] = normUtf16Cursor + clusters[k]!.utf16Start
        }
        nodeOffsets[clusters.length] = i
        normOffsets[clusters.length] = normUtf16Cursor + segText.length

        const run: TextRun = {
          charStart: charCursor,
          charEnd: charCursor + clusters.length,
          utf16NormStart: normUtf16Cursor,
          utf16NormEnd: normUtf16Cursor + segText.length,
          node,
          nodeUtf16Start: segStart,
          nodeUtf16End: i,
          graphemeNodeUtf16Offsets: nodeOffsets,
          graphemeNormUtf16Offsets: normOffsets,
        }
        pushRun(run, segText)
      }

      hasContent = true
      lastEmittedWasBreak = false
      lastEmittedWasSpace = false
    }
  }

  return new TextMap(
    container,
    textChunks.join(''),
    charCursor,
    runs,
    textNodes,
    nodeRunsMap,
    locale,
  )
}
