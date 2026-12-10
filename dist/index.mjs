import { _ as createRangeFromOffsets, a as TextMap, b as getSelectionClientRects, c as countGraphemes, d as getParagraphBoundaryAtOffset, f as getWordBoundaryAtOffset, g as createCollapsedRangeAtOffset, h as supportsCustomHighlightApi, i as getVisualViewportBounds, l as segmentGraphemes, m as isWebKitBrowser, n as TypedEventEmitter, o as buildTextMap, p as resolvePointToOffset, r as computeToolbarPosition, s as collectTextTokens, t as createTextAnnotator, u as sliceByGrapheme, v as getHandleAnchorPoints, y as getSelectionBoundingRect } from "./engine-BpH1smgO.mjs";
// src/annotations/persistence.ts
function createMemoryPersistenceAdapter(initialData = {}) {
	const store = /* @__PURE__ */ new Map();
	for (const [passageId, items] of Object.entries(initialData)) store.set(passageId, items.map((item) => ({ ...item })));
	return {
		load(passageId) {
			return (store.get(passageId) ?? []).map((item) => ({ ...item }));
		},
		save(passageId, annotations) {
			store.set(passageId, annotations.map((item) => ({ ...item })));
		}
	};
}
function createLocalStoragePersistenceAdapter(keyPrefix = "tse:annotations:") {
	const getStorage = () => {
		try {
			if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
		} catch {
			return null;
		}
		return null;
	};
	return {
		load(passageId) {
			const storage = getStorage();
			if (!storage) return [];
			try {
				const raw = storage.getItem(`${keyPrefix}${passageId}`);
				if (!raw) return [];
				const parsed = JSON.parse(raw);
				if (!Array.isArray(parsed)) return [];
				return parsed.filter((item) => typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.startOffset === "number" && typeof item.endOffset === "number");
			} catch {
				return [];
			}
		},
		save(passageId, annotations) {
			const storage = getStorage();
			if (!storage) return;
			try {
				storage.setItem(`${keyPrefix}${passageId}`, JSON.stringify(annotations));
			} catch {}
		}
	};
}
export { TextMap, TypedEventEmitter, buildTextMap, collectTextTokens, computeToolbarPosition, countGraphemes, createCollapsedRangeAtOffset, createLocalStoragePersistenceAdapter, createMemoryPersistenceAdapter, createRangeFromOffsets, createTextAnnotator, getHandleAnchorPoints, getParagraphBoundaryAtOffset, getSelectionBoundingRect, getSelectionClientRects, getVisualViewportBounds, getWordBoundaryAtOffset, isWebKitBrowser, resolvePointToOffset, segmentGraphemes, sliceByGrapheme, supportsCustomHighlightApi };
