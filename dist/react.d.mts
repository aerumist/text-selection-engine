import { CSSProperties, ReactNode, RefObject } from "react";
import { c as SelectionConfig, d as TextAnnotator, g as ToolbarConfig, m as TextSelection, r as AnnotationsConfig, s as RenderMode, u as TextAnnotation } from "./index-qPzE6CtW.mjs";
interface AnnotatablePassageProps {
  passageId: string;
  content?: ReactNode;
  children?: ReactNode;
  annotations?: TextAnnotation[];
  selection?: SelectionConfig;
  annotationsConfig?: AnnotationsConfig;
  toolbar?: ToolbarConfig;
  renderMode?: RenderMode;
  className?: string;
  style?: CSSProperties;
  onSelectionChange?: (selection: TextSelection | null) => void;
  onSelectionComplete?: (selection: TextSelection) => void;
  onAnnotationChange?: (annotations: TextAnnotation[]) => void;
}
export declare const AnnotatablePassage: import("react").ForwardRefExoticComponent<AnnotatablePassageProps & import("react").RefAttributes<TextAnnotator | null>>;
interface UseTextAnnotatorOptions {
  passageId: string;
  selection?: SelectionConfig;
  annotations?: AnnotationsConfig;
  toolbar?: ToolbarConfig;
  renderMode?: RenderMode;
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
  onAnnotationChange?: (annotations: TextAnnotation[]) => void;
}
/**
 * Imperatively attaches a TextAnnotator instance to a container ref without forcing
 * React re-renders during pointer movement or handle dragging.
 */
export declare function useTextAnnotator(containerRef: RefObject<HTMLElement | null>, options: UseTextAnnotatorOptions): RefObject<TextAnnotator | null>;
export type { AnnotatablePassageProps, UseTextAnnotatorOptions };