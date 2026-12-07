import {
  forwardRef,
  useEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type {
  AnnotationsConfig,
  RenderMode,
  SelectionConfig,
  TextAnnotation,
  TextAnnotator,
  TextSelection,
  ToolbarConfig,
} from '../../types'
import { useTextAnnotator } from './useTextAnnotator'

export interface AnnotatablePassageProps {
  passageId: string
  content?: ReactNode
  children?: ReactNode
  annotations?: TextAnnotation[]
  selection?: SelectionConfig
  annotationsConfig?: AnnotationsConfig
  toolbar?: ToolbarConfig
  renderMode?: RenderMode
  className?: string
  style?: CSSProperties
  onSelectionChange?: (selection: TextSelection | null) => void
  onSelectionComplete?: (selection: TextSelection) => void
  onAnnotationChange?: (annotations: TextAnnotation[]) => void
}

export const AnnotatablePassage = forwardRef<TextAnnotator | null, AnnotatablePassageProps>(
  function AnnotatablePassage(
    {
      passageId,
      content,
      children,
      annotations,
      selection,
      annotationsConfig,
      toolbar,
      renderMode,
      className,
      style,
      onSelectionChange,
      onSelectionComplete,
      onAnnotationChange,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const suppressNextChangeRef = useRef(false)

    const annotatorRef = useTextAnnotator(containerRef, {
      passageId,
      selection,
      annotations: annotationsConfig,
      toolbar,
      renderMode,
      onSelectionChange,
      onSelectionComplete,
      onAnnotationChange: (list) => {
        if (suppressNextChangeRef.current) return
        onAnnotationChange?.(list)
      },
    })

    useEffect(() => {
      const instance = annotatorRef.current
      if (typeof ref === 'function') {
        ref(instance)
        return () => ref(null)
      }
      if (ref) {
        ref.current = instance
        return () => {
          ref.current = null
        }
      }
    }, [ref, annotatorRef, passageId, renderMode])

    useEffect(() => {
      const instance = annotatorRef.current
      if (!instance || !annotations) return
      suppressNextChangeRef.current = true
      instance.loadAnnotations(annotations)
      suppressNextChangeRef.current = false
    }, [annotations, annotatorRef, passageId])

    useEffect(() => {
      annotatorRef.current?.refresh()
    }, [content, children, annotatorRef])

    return (
      <div
        ref={containerRef}
        className={className}
        style={style}
        data-passage-id={passageId}
      >
        {content ?? children}
      </div>
    )
  },
)
