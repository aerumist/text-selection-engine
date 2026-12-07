import { describe, expect, test } from 'vitest'
import {
  buildTextMap,
  countGraphemes,
  createRangeFromOffsets,
  getParagraphBoundaryAtOffset,
  getWordBoundaryAtOffset,
  segmentGraphemes,
  sliceByGrapheme,
} from '../src'

describe('Unicode & Grapheme utilities', () => {
  test('never splits surrogate pairs or combining clusters', () => {
    const text = 'A🌍e\u0301B'
    const clusters = segmentGraphemes(text)
    expect(clusters.map((c) => c.text)).toEqual(['A', '🌍', 'e\u0301', 'B'])
    expect(countGraphemes(text)).toBe(4)
    expect(sliceByGrapheme(text, 1, 3)).toBe('🌍e\u0301')
  })
})

describe('TextMap & TreeWalker indexing', () => {
  test('normalizes nested HTML, inline elements, lists, and paragraph breaks', () => {
    const container = document.createElement('div')
    container.innerHTML = `
      <h2>  Title   Heading </h2>
      <p>
        First   <strong>bold</strong> and
        <em>italic</em> <a href="#x">link</a>.<br />
        Line two.
      </p>
      <ul>
        <li>Item one</li>
        <li>Item two</li>
      </ul>
      <script>const hidden = 1;</script>
      <div data-tse-ignore="true">Overlay ignored</div>
    `

    const map = buildTextMap(container)
    expect(map.normalizedText).toBe(
      'Title Heading\nFirst bold and italic link.\nLine two.\nItem one\nItem two',
    )

    const idxBold = map.normalizedText.indexOf('bold')
    const range = createRangeFromOffsets(map, idxBold, idxBold + 4)
    expect(range).not.toBeNull()
    expect(range!.toString()).toBe('bold')

    // Multi-paragraph selection range
    const idxLink = map.normalizedText.indexOf('link')
    const idxItem = map.normalizedText.indexOf('Item one')
    const multiRange = createRangeFromOffsets(map, idxLink, idxItem + 8)
    expect(multiRange).not.toBeNull()
    expect(multiRange!.toString()).toContain('link')
    expect(multiRange!.toString()).toContain('Item one')
  })

  test('maps multiple adjacent text nodes and surrogate pairs to exact DOM Ranges', () => {
    const container = document.createElement('div')
    const p = document.createElement('p')
    p.append(
      document.createTextNode('Hi '),
      document.createTextNode('🌍 '),
      document.createTextNode('world!'),
    )
    container.appendChild(p)

    const map = buildTextMap(container)
    // "Hi 🌍 world!" -> H(0) i(1) ' '(2) 🌍(3) ' '(4) w(5) o(6) r(7) l(8) d(9) !(10)
    expect(map.charLength).toBe(11)
    expect(map.slice(3, 4)).toBe('🌍')
    expect(map.slice(5, 10)).toBe('world')

    const emojiRange = createRangeFromOffsets(map, 3, 4)
    expect(emojiRange).not.toBeNull()
    expect(emojiRange!.toString()).toBe('🌍')

    const crossRange = createRangeFromOffsets(map, 1, 8)
    expect(crossRange).not.toBeNull()
    expect(crossRange!.toString()).toBe('i 🌍 wor')

    // Reverse DOM point -> charOffset lookup
    const worldNode = p.childNodes[2] as Text
    expect(map.domPointToCharOffset(worldNode, 0)).toBe(5)
    expect(map.domPointToCharOffset(worldNode, 5)).toBe(10)
  })

  test('detects word boundaries and paragraph boundaries accurately', () => {
    const container = document.createElement('div')
    container.innerHTML = `<p>Sponge cities—built wisely—thrive! Don't stop.</p><p>Next paragraph.</p>`

    const map = buildTextMap(container)
    const idxCities = map.normalizedText.indexOf('cities')
    const word = getWordBoundaryAtOffset(map, idxCities + 2)
    expect(word).toEqual({
      startOffset: idxCities,
      endOffset: idxCities + 'cities'.length,
      text: 'cities',
    })

    const idxDont = map.normalizedText.indexOf("Don't")
    const contraction = getWordBoundaryAtOffset(map, idxDont + 1)
    expect(contraction?.text).toBe("Don't")

    // Punctuation does not return word unless snapToAdjacentWord is true
    const idxDash = map.normalizedText.indexOf('—')
    expect(getWordBoundaryAtOffset(map, idxDash)).toBeNull()
    expect(getWordBoundaryAtOffset(map, idxDash, { snapToAdjacentWord: true })?.text).toBe(
      'cities',
    )

    const para1 = getParagraphBoundaryAtOffset(map, idxCities)
    expect(para1?.text).toBe("Sponge cities—built wisely—thrive! Don't stop.")
  })
})
