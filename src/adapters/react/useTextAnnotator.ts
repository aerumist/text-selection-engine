import { useEffect, useRef, type RefObject } from 'react'
import { createTextAnnotator } from '../../core/engine'
import type {
  AnnotationsConfig,
  RenderMode,
  SelectionConfig,
  TextAnnotation,
  TextAnnotator,
  TextAnnotatorOptions,
  TextSelection,
  ToolbarConfig,
} from '../../types'

export interface UseTextAnnotatorOptions {
  passageId: string
  selection?: SelectionConfig
  annotations?: AnnotationsConfig
  toolbar?: ToolbarConfig
  renderMode?: RenderMode
  observeMutations?: boolean
  onSelectionStart?: (selection: TextSelection | null) => void
  onSelectionChange?: (selection: TextSelection | null) => void
  onSelectionComplete?: (selection: TextSelection) => void
  onSelectionClear?: () => void
  onSelectionCancel?: () => void
  onAnnotationCreate?: (annotation: TextAnnotation) => void
  onAnnotationUpdate?: (annotation: TextAnnotation) => void
  onAnnotationRemove?: (annotation: TextAnnotation) => void
  onAnnotationsLoad?: (annotations: TextAnnotation[]) => void
  onAnnotationChange?: (annotations: TextAnnotation[]) => void
}

/**
 * Imperatively attaches a TextAnnotator instance to a container ref without forcing
 * React re-renders during pointer movement or handle dragging.
 */
export function useTextAnnotator(
  containerRef: RefObject<HTMLElement | null>,
  options: UseTextAnnotatorOptions,
): RefObject<TextAnnotator | null> {
  const annotatorRef = useRef<TextAnnotator | null>(null)
  const callbacksRef = useRef(options)
  callbacksRef.current = options

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const opts: TextAnnotatorOptions = {
      container,
      passageId: options.passageId,
      selection: options.selection,
      annotations: options.annotations,
      toolbar: options.toolbar,
      renderMode: options.renderMode,
      observeMutations: options.observeMutations,
      onSelectionStart: (s) => callbacksRef.current.onSelectionStart?.(s),
      onSelectionChange: (s) => callbacksRef.current.onSelectionChange?.(s),
      onSelectionComplete: (s) => callbacksRef.current.onSelectionComplete?.(s),
      onSelectionClear: () => callbacksRef.current.onSelectionClear?.(),
      onSelectionCancel: () => callbacksRef.current.onSelectionCancel?.(),
      onAnnotationsLoad: (list) => callbacksRef.current.onAnnotationsLoad?.(list),
      onAnnotationCreate: (ann) => {
        callbacksRef.current.onAnnotationCreate?.(ann)
        callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations())
      },
      onAnnotationUpdate: (ann) => {
        callbacksRef.current.onAnnotationUpdate?.(ann)
        callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations())
      },
      onAnnotationRemove: (ann) => {
        callbacksRef.current.onAnnotationRemove?.(ann)
        callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations())
      },
    }

    const annotator = createTextAnnotator(opts)
    annotatorRef.current = annotator

    return () => {
      annotator.destroy()
      if (annotatorRef.current === annotator) {
        annotatorRef.current = null
      }
    }
    // Re-create only when passageId or structural engine configuration changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef, options.passageId, options.renderMode, options.observeMutations])

  return annotatorRef
}
