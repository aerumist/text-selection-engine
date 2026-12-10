export { createTextAnnotator } from './core/engine'
export { TypedEventEmitter } from './core/events'
export {
  createLocalStoragePersistenceAdapter,
  createMemoryPersistenceAdapter,
} from './annotations/persistence'
export { buildTextMap, TextMap } from './text/text-map'
export type { DomPoint, TextRun } from './text/text-map'
export { collectTextTokens } from './text/text-node-index'
export {
  getParagraphBoundaryAtOffset,
  getWordBoundaryAtOffset,
} from './text/word-boundary'
export type { WordBoundary, WordBoundaryOptions } from './text/word-boundary'
export {
  createCollapsedRangeAtOffset,
  createRangeFromOffsets,
} from './text/range-factory'
export { resolvePointToOffset } from './text/position-mapper'
export type { ResolvePointOptions } from './text/position-mapper'
export {
  getHandleAnchorPoints,
  getSelectionBoundingRect,
  getSelectionClientRects,
} from './selection/selection-geometry'
export { isWebKitBrowser, supportsCustomHighlightApi } from './rendering/overlay-manager'
export { computeToolbarPosition, getVisualViewportBounds } from './toolbar/toolbar-positioner'
export {
  countGraphemes,
  segmentGraphemes,
  sliceByGrapheme,
} from './utils/unicode'
export type { GraphemeCluster } from './utils/unicode'

export type {
  AnnotationPersistenceAdapter,
  AnnotationsConfig,
  AnnotationType,
  CreateHighlightOptions,
  CreateNoteOptions,
  HighlightColor,
  RenderMode,
  SelectionConfig,
  SelectionDirection,
  TextAnnotation,
  TextAnnotator,
  TextAnnotatorEvents,
  TextAnnotatorOptions,
  TextSelection,
  ToolbarActionKind,
  ToolbarConfig,
  ToolbarRenderContext,
  UpdateAnnotationPatch,
} from './types'
