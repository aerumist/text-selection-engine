import { _ as ToolbarRenderContext, a as CreateNoteOptions, c as SelectionConfig, d as TextAnnotator, f as TextAnnotatorEvents, g as ToolbarConfig, h as ToolbarActionKind, i as CreateHighlightOptions, l as SelectionDirection, m as TextSelection, n as AnnotationType, o as HighlightColor, p as TextAnnotatorOptions, r as AnnotationsConfig, s as RenderMode, t as AnnotationPersistenceAdapter, u as TextAnnotation, v as UpdateAnnotationPatch } from "./index-qPzE6CtW.mjs";
export declare function createTextAnnotator(options: TextAnnotatorOptions): TextAnnotator;
export declare class TypedEventEmitter<EventMap extends { [K in keyof EventMap]: (...args: never[]) => void; }> {
  private readonly listeners;
  on<K extends keyof EventMap>(event: K, listener: EventMap[K]): () => void;
  emit<K extends keyof EventMap>(event: K, ...args: Parameters<EventMap[K]>): void;
  clear(): void;
}
export declare function createMemoryPersistenceAdapter(initialData?: Record<string, TextAnnotation[]>): AnnotationPersistenceAdapter;
export declare function createLocalStoragePersistenceAdapter(keyPrefix?: string): AnnotationPersistenceAdapter;
interface DomPoint {
  node: Node;
  offset: number;
}
interface TextRun {
  charStart: number;
  charEnd: number;
  utf16NormStart: number;
  utf16NormEnd: number;
  node: Text | null;
  nodeUtf16Start: number;
  nodeUtf16End: number;
  /**
   * Present when graphemes in this run do not map 1:1 to UTF-16 units inside `node.data`
   * (e.g. surrogate pairs, combining marks, or collapsed whitespace).
   * Length is `charEnd - charStart + 1`.
   */
  graphemeNodeUtf16Offsets: number[] | null;
  /**
   * Present when graphemes in this run do not map 1:1 to UTF-16 units inside `normalizedText`.
   * Length is `charEnd - charStart + 1`.
   */
  graphemeNormUtf16Offsets: number[] | null;
  anchorElement?: Element;
}
export declare class TextMap {
  readonly container: HTMLElement;
  readonly locale?: string;
  readonly normalizedText: string;
  readonly charLength: number;
  readonly runs: readonly TextRun[];
  readonly textNodes: readonly Text[];
  private readonly nodeRunsMap;
  private readonly normUtf16ByChar;
  private readonly isAsciiNormalized;
  constructor(container: HTMLElement, normalizedText: string, charLength: number, runs: TextRun[], textNodes: Text[], nodeRunsMap: Map<Text, TextRun[]>, locale?: string);
  charOffsetToNormUtf16(charOffset: number): number;
  normUtf16ToCharOffset(utf16Offset: number): number;
  slice(startOffset: number, endOffset: number): string;
  charOffsetToDomPoint(charOffset: number, bias?: 'start' | 'end'): DomPoint | null;
  domPointToCharOffset(node: Node, utf16Offset: number): number | null;
  private getNodeUtf16OffsetInRun;
  private findRunIndexAtOrAfter;
  private findRunIndexForEnd;
  private elementPointToCharOffset;
  private findNearestCharOffsetForUnindexedNode;
}
export declare function buildTextMap(container: HTMLElement, locale?: string): TextMap;
type IndexToken = {
  kind: 'text';
  node: Text;
  preformatted: boolean;
} | {
  kind: 'br';
  element: Element;
} | {
  kind: 'block-break';
  element: Element;
};
/**
 * Traverses the container with TreeWalker in document order without mutating the DOM,
 * producing text-node, <br>, and block-boundary tokens.
 */
export declare function collectTextTokens(container: HTMLElement): IndexToken[];
interface WordBoundary {
  startOffset: number;
  endOffset: number;
  text: string;
}
interface WordBoundaryOptions {
  /**
   * When charOffset sits right on a boundary after a word (e.g. start of trailing space or punctuation),
   * snap to that adjacent word. Default: false.
   */
  snapToAdjacentWord?: boolean;
}
export declare function getWordBoundaryAtOffset(textMap: TextMap, charOffset: number, options?: WordBoundaryOptions): WordBoundary | null;
export declare function getParagraphBoundaryAtOffset(textMap: TextMap, charOffset: number): WordBoundary | null;
/**
 * Creates a DOM Range corresponding to normalized passage offsets `[startOffset, endOffset)`.
 */
export declare function createRangeFromOffsets(textMap: TextMap, startOffset: number, endOffset: number): Range | null;
/**
 * Creates a collapsed DOM Range at a single normalized passage offset.
 */
export declare function createCollapsedRangeAtOffset(textMap: TextMap, offset: number, bias?: 'start' | 'end'): Range | null;
interface ResolvePointOptions {
  /**
   * When true (e.g. long-press word hit-testing), verify the pointer actually hits text
   * near (clientX, clientY) and adjust caret boundary snaps so tapping the right half of a
   * word's last character picks that character instead of the following space.
   */
  forWordHitTest?: boolean;
  /** Maximum distance in CSS pixels for word hit-testing when caret API misses. Default: 12. */
  hitSlop?: number;
}
/**
 * Resolves viewport coordinates `(clientX, clientY)` to a normalized `TextMap` character offset.
 */
export declare function resolvePointToOffset(textMap: TextMap, container: HTMLElement, clientX: number, clientY: number, options?: ResolvePointOptions): number | null;
interface HandleAnchorPoints {
  startPoint: {
    x: number;
    y: number;
    height: number;
  };
  endPoint: {
    x: number;
    y: number;
    height: number;
  };
}
/**
 * Extracts visible client rects for a Range and merges horizontally adjacent/overlapping
 * fragments on the same visual line.
 */
export declare function getSelectionClientRects(range: Range): DOMRect[];
export declare function getSelectionBoundingRect(rects: readonly DOMRect[]): DOMRect | null;
export declare function getHandleAnchorPoints(rects: readonly DOMRect[]): HandleAnchorPoints | null;
export declare function supportsCustomHighlightApi(): boolean;
/**
 * Detects WebKit engines (Safari, iPadOS/iOS browsers including WKWebView/CriOS, and Playwright WebKit)
 * where `::highlight()` is suppressed inside `user-select: none` containers (WebKit Bug #278455).
 */
export declare function isWebKitBrowser(): boolean;
interface ViewportBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface ToolbarPosition {
  left: number;
  top: number;
  placement: 'above' | 'below';
}
export declare function getVisualViewportBounds(): ViewportBounds;
interface ComputeToolbarPositionOptions {
  anchorRect: DOMRect;
  toolbarWidth: number;
  toolbarHeight: number;
  preferredPlacement?: 'above' | 'below';
  gap?: number;
  handleClearance?: number;
  viewportPadding?: number;
  viewport?: ViewportBounds;
}
/**
 * Computes viewport-safe fixed coordinates for the floating toolbar so it stays visible
 * on mobile screens (including when soft keyboards shrink visualViewport) and avoids
 * covering selected text or bottom selection handles.
 */
export declare function computeToolbarPosition(options: ComputeToolbarPositionOptions): ToolbarPosition;
interface GraphemeCluster {
  text: string;
  utf16Start: number;
  utf16End: number;
}
/**
 * Splits a string into user-visible grapheme clusters with exact UTF-16 code unit spans.
 * Falls back to Unicode code-point iteration when Intl.Segmenter is unavailable so surrogate
 * pairs are never split.
 */
export declare function segmentGraphemes(text: string, locale?: string): GraphemeCluster[];
export declare function sliceByGrapheme(text: string, start: number, end?: number, locale?: string): string;
export declare function countGraphemes(text: string, locale?: string): number;
export type { AnnotationPersistenceAdapter, AnnotationType, AnnotationsConfig, CreateHighlightOptions, CreateNoteOptions, DomPoint, GraphemeCluster, HighlightColor, RenderMode, ResolvePointOptions, SelectionConfig, SelectionDirection, TextAnnotation, TextAnnotator, TextAnnotatorEvents, TextAnnotatorOptions, TextRun, TextSelection, ToolbarActionKind, ToolbarConfig, ToolbarRenderContext, UpdateAnnotationPatch, WordBoundary, WordBoundaryOptions };