type SelectionDirection = 'forward' | 'backward';
interface TextSelection {
  passageId: string;
  startOffset: number;
  endOffset: number;
  selectedText: string;
  direction: SelectionDirection;
}
type AnnotationType = 'highlight' | 'note';
type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | (string & {});
interface TextAnnotation {
  id: string;
  passageId: string;
  startOffset: number;
  endOffset: number;
  selectedText: string;
  type: AnnotationType;
  color?: HighlightColor;
  note?: string;
  createdAt: string;
  updatedAt: string;
}
interface SelectionConfig {
  enabled?: boolean;
  /** Long-press recognition duration in milliseconds. Default: 400. */
  longPressDuration?: number;
  /** Pointer movement tolerance in CSS pixels before cancelling long-press. Default: 10. */
  movementTolerance?: number;
  /** Select the enclosing word on long-press. Default: true. */
  selectWordsOnLongPress?: boolean;
  /** Render draggable start/end handles. Default: true. */
  draggableHandles?: boolean;
  /** Allow desktop mouse click-and-drag selection. Default: true. */
  desktopDragSelection?: boolean;
  /** Allow desktop double-click word selection. Default: true. */
  doubleClickWordSelection?: boolean;
  /** Controls when native contextmenu is suppressed inside container. Default: 'touch'. */
  suppressContextMenu?: 'touch' | 'always' | 'never';
  /** Locale for Intl.Segmenter word/grapheme segmentation. Default: undefined (runtime default). */
  locale?: string;
}
interface AnnotationPersistenceAdapter {
  load(passageId: string): Promise<TextAnnotation[]> | TextAnnotation[];
  save(passageId: string, annotations: TextAnnotation[]): Promise<void> | void;
  create?(annotation: TextAnnotation): Promise<void> | void;
  update?(annotation: TextAnnotation): Promise<void> | void;
  delete?(passageId: string, id: string): Promise<void> | void;
}
interface AnnotationsConfig {
  enabled?: boolean;
  highlights?: boolean;
  notes?: boolean;
  defaultColor?: HighlightColor;
  colors?: HighlightColor[];
  persistence?: AnnotationPersistenceAdapter;
}
type ToolbarActionKind = 'highlight' | 'color' | 'note' | 'remove' | 'clear';
interface ToolbarRenderContext {
  selection: TextSelection | null;
  activeAnnotation: TextAnnotation | null;
  annotationsAtSelection: TextAnnotation[];
  colors: HighlightColor[];
  actions: {
    highlight: (color?: HighlightColor) => TextAnnotation | null;
    setColor: (color: HighlightColor) => void;
    addOrEditNote: (note: string, color?: HighlightColor) => TextAnnotation | null;
    removeAnnotation: (id?: string) => boolean;
    clearSelection: () => void;
  };
}
interface ToolbarConfig {
  enabled?: boolean;
  /** Preferred placement relative to the selection rect. Default: 'above'. */
  placement?: 'above' | 'below';
  /** Margin from selection and viewport edges in CSS px. Default: 10. */
  offset?: number;
  /** Dismiss selection/toolbar when clicking/tapping outside. Default: true. */
  dismissOnOutsideInteraction?: boolean;
  /** Custom renderer callback for headless / custom UI integrations. */
  onShow?: (element: HTMLElement | null, context: ToolbarRenderContext, rect: DOMRect) => void;
  onHide?: () => void;
  /** Optional hook to supply custom toolbar DOM inside the floating host. */
  render?: (context: ToolbarRenderContext) => HTMLElement | null;
  /** Optional portal target element for toolbar DOM (defaults to fullscreenElement if enclosing container, else document.body). */
  mountTarget?: HTMLElement;
}
type RenderMode = 'auto' | 'custom-highlight' | 'overlay';
interface TextAnnotatorEvents {
  selectionstart: (selection: TextSelection | null) => void;
  selectionchange: (selection: TextSelection | null) => void;
  selectioncomplete: (selection: TextSelection) => void;
  selectionclear: () => void;
  selectioncancel: () => void;
  annotationcreate: (annotation: TextAnnotation) => void;
  annotationupdate: (annotation: TextAnnotation) => void;
  annotationremove: (annotation: TextAnnotation) => void;
  annotationsload: (annotations: TextAnnotation[]) => void;
  annotationtap: (annotation: TextAnnotation, event: PointerEvent) => void;
  error: (error: unknown) => void;
}
interface TextAnnotatorOptions {
  container: HTMLElement;
  passageId: string;
  selection?: SelectionConfig;
  annotations?: AnnotationsConfig;
  toolbar?: ToolbarConfig;
  renderMode?: RenderMode;
  /** Automatically watch DOM mutations inside container to invalidate text map cache. Default: true. */
  observeMutations?: boolean;
  onSelectionStart?: (selection: TextSelection | null) => void;
  onSelectionChange?: (selection: TextSelection | null) => void;
  onSelectionComplete?: (selection: TextSelection) => void;
  onSelectionClear?: () => void;
  onSelectionCancel?: () => void;
  onAnnotationCreate?: (annotation: TextAnnotation) => void;
  onAnnotationUpdate?: (annotation: TextAnnotation) => void;
  onAnnotationRemove?: (annotation: TextAnnotation) => void;
  onAnnotationsLoad?: (annotations: TextAnnotation[]) => void;
  onAnnotationTap?: (annotation: TextAnnotation, event: PointerEvent) => void;
  onError?: (error: unknown) => void;
}
interface CreateHighlightOptions {
  startOffset?: number;
  endOffset?: number;
  color?: HighlightColor;
}
interface CreateNoteOptions {
  startOffset?: number;
  endOffset?: number;
  color?: HighlightColor;
  annotationId?: string;
}
interface UpdateAnnotationPatch {
  color?: HighlightColor;
  note?: string | null;
  type?: AnnotationType;
}
interface TextAnnotator {
  readonly passageId: string;
  readonly container: HTMLElement;
  readonly ready: Promise<void>;
  getSelection(): TextSelection | null;
  setSelection(startOffset: number, endOffset: number, direction?: SelectionDirection): TextSelection | null;
  clearSelection(): void;
  createHighlight(options?: CreateHighlightOptions): TextAnnotation | null;
  createNote(note: string, options?: CreateNoteOptions): TextAnnotation | null;
  updateAnnotation(id: string, patch: UpdateAnnotationPatch): TextAnnotation | null;
  removeAnnotation(id: string): boolean;
  getAnnotation(id: string): TextAnnotation | null;
  getAnnotations(): TextAnnotation[];
  getNotes(): TextAnnotation[];
  getAnnotationsAtOffset(offset: number): TextAnnotation[];
  loadAnnotations(annotations: TextAnnotation[]): void;
  refresh(): void;
  getNormalizedText(): string;
  on<K extends keyof TextAnnotatorEvents>(event: K, listener: TextAnnotatorEvents[K]): () => void;
  destroy(): void;
}
export { ToolbarRenderContext as _, CreateNoteOptions as a, SelectionConfig as c, TextAnnotator as d, TextAnnotatorEvents as f, ToolbarConfig as g, ToolbarActionKind as h, CreateHighlightOptions as i, SelectionDirection as l, TextSelection as m, AnnotationType as n, HighlightColor as o, TextAnnotatorOptions as p, AnnotationsConfig as r, RenderMode as s, AnnotationPersistenceAdapter as t, TextAnnotation as u, UpdateAnnotationPatch as v };