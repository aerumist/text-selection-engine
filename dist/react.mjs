import { forwardRef, useEffect, useRef } from "react";
import { t as createTextAnnotator } from "./engine-BW0eHGQT.mjs";
import { jsx } from "react/jsx-runtime";
// src/adapters/react/useTextAnnotator.ts
/**
* Imperatively attaches a TextAnnotator instance to a container ref without forcing
* React re-renders during pointer movement or handle dragging.
*/
function useTextAnnotator(containerRef, options) {
	const annotatorRef = useRef(null);
	const callbacksRef = useRef(options);
	callbacksRef.current = options;
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		const opts = {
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
				callbacksRef.current.onAnnotationCreate?.(ann);
				callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations());
			},
			onAnnotationUpdate: (ann) => {
				callbacksRef.current.onAnnotationUpdate?.(ann);
				callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations());
			},
			onAnnotationRemove: (ann) => {
				callbacksRef.current.onAnnotationRemove?.(ann);
				callbacksRef.current.onAnnotationChange?.(annotator.getAnnotations());
			}
		};
		const annotator = createTextAnnotator(opts);
		annotatorRef.current = annotator;
		return () => {
			annotator.destroy();
			if (annotatorRef.current === annotator) annotatorRef.current = null;
		};
	}, [
		containerRef,
		options.passageId,
		options.renderMode,
		options.observeMutations
	]);
	return annotatorRef;
}
// src/adapters/react/AnnotatablePassage.tsx
const AnnotatablePassage = forwardRef(function AnnotatablePassage({ passageId, content, children, annotations, selection, annotationsConfig, toolbar, renderMode, className, style, onSelectionChange, onSelectionComplete, onAnnotationChange }, ref) {
	const containerRef = useRef(null);
	const suppressNextChangeRef = useRef(false);
	const annotatorRef = useTextAnnotator(containerRef, {
		passageId,
		selection,
		annotations: annotationsConfig,
		toolbar,
		renderMode,
		onSelectionChange,
		onSelectionComplete,
		onAnnotationChange: (list) => {
			if (suppressNextChangeRef.current) return;
			onAnnotationChange?.(list);
		}
	});
	useEffect(() => {
		const instance = annotatorRef.current;
		if (typeof ref === "function") {
			ref(instance);
			return () => ref(null);
		}
		if (ref) {
			ref.current = instance;
			return () => {
				ref.current = null;
			};
		}
	}, [
		ref,
		annotatorRef,
		passageId,
		renderMode
	]);
	useEffect(() => {
		const instance = annotatorRef.current;
		if (!instance || !annotations) return;
		suppressNextChangeRef.current = true;
		instance.loadAnnotations(annotations);
		suppressNextChangeRef.current = false;
	}, [
		annotations,
		annotatorRef,
		passageId
	]);
	useEffect(() => {
		annotatorRef.current?.refresh();
	}, [
		content,
		children,
		annotatorRef
	]);
	return /* @__PURE__ */ jsx("div", {
		ref: containerRef,
		className,
		style,
		"data-passage-id": passageId,
		children: content ?? children
	});
});
export { AnnotatablePassage, useTextAnnotator };
