// src/utils/dom.ts
const ENGINE_IGNORE_ATTR = "data-tse-ignore";
const BLOCK_TAG_NAMES = /* @__PURE__ */ new Set([
	"ADDRESS",
	"ARTICLE",
	"ASIDE",
	"BLOCKQUOTE",
	"DD",
	"DETAILS",
	"DIALOG",
	"DIV",
	"DL",
	"DT",
	"FIELDSET",
	"FIGCAPTION",
	"FIGURE",
	"FOOTER",
	"FORM",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
	"HEADER",
	"HGROUP",
	"HR",
	"LI",
	"MAIN",
	"NAV",
	"OL",
	"P",
	"PRE",
	"SECTION",
	"TABLE",
	"TBODY",
	"TD",
	"TFOOT",
	"TH",
	"THEAD",
	"TR",
	"UL"
]);
const SKIP_ELEMENT_TAGS = /* @__PURE__ */ new Set([
	"SCRIPT",
	"STYLE",
	"NOSCRIPT",
	"TEMPLATE",
	"TEXTAREA",
	"SELECT",
	"OPTION",
	"SVG",
	"MATH"
]);
const INTERACTIVE_SELECTOR = "a[href], button, input, textarea, select, option, label, [role=\"button\"], [role=\"link\"], [contenteditable=\"true\"]";
function isSkippedElement(el) {
	return el.hasAttribute(ENGINE_IGNORE_ATTR) || SKIP_ELEMENT_TAGS.has(el.tagName);
}
function isBlockElement(el) {
	if (BLOCK_TAG_NAMES.has(el.tagName)) return true;
	if (typeof getComputedStyle === "function") {
		const display = getComputedStyle(el).display;
		if (display === "block" || display === "flex" || display === "grid" || display === "list-item" || display === "table" || display === "table-row" || display === "table-cell") return true;
	}
	return false;
}
function isInteractiveTarget(target, container) {
	if (!(target instanceof Element)) return false;
	if (!container.contains(target)) return false;
	const interactive = target.closest(INTERACTIVE_SELECTOR);
	return interactive !== null && container.contains(interactive) && interactive !== container;
}
function isEditableTarget(target) {
	if (!(target instanceof Element)) return false;
	return target.closest("input, textarea, select, [contenteditable=\"true\"]") !== null;
}
function markEngineIgnore(el) {
	el.setAttribute(ENGINE_IGNORE_ATTR, "true");
	return el;
}
function getScrollableAncestors(el) {
	const result = [];
	let current = el;
	while (current) {
		const style = typeof getComputedStyle === "function" ? getComputedStyle(current) : null;
		if (style) {
			const overflowY = style.overflowY;
			const overflowX = style.overflowX;
			if (overflowY === "auto" || overflowY === "scroll" || overflowX === "auto" || overflowX === "scroll") result.push(current);
		}
		current = current.parentElement;
	}
	if (typeof window !== "undefined") result.push(window);
	return result;
}
function clamp(value, min, max) {
	return Math.min(Math.max(value, min), max);
}
/**
* Resolves where floating overlay UI (toolbar, selection handles) should mount so it
* stays visible inside the active fullscreen top layer when an ancestor is fullscreened.
*/
function resolvePortalTarget(container, explicitTarget) {
	if (explicitTarget && explicitTarget.isConnected) return explicitTarget;
	const fs = typeof document !== "undefined" ? document.fullscreenElement : null;
	if (fs instanceof HTMLElement && (!container || fs.contains(container))) return fs;
	return document.body;
}
// src/utils/id.ts
let counter = 0;
function generateId(prefix = "tse") {
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `${prefix}-${crypto.randomUUID()}`;
	counter += 1;
	return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}
// src/annotations/highlight-manager.ts
function buildHighlightAnnotation(input) {
	const now = (/* @__PURE__ */ new Date()).toISOString();
	return {
		id: generateId("hl"),
		passageId: input.passageId,
		startOffset: input.startOffset,
		endOffset: input.endOffset,
		selectedText: input.selectedText,
		type: "highlight",
		color: input.color,
		createdAt: now,
		updatedAt: now
	};
}
// src/annotations/note-manager.ts
function buildNoteAnnotation(input) {
	const now = (/* @__PURE__ */ new Date()).toISOString();
	return {
		id: generateId("note"),
		passageId: input.passageId,
		startOffset: input.startOffset,
		endOffset: input.endOffset,
		selectedText: input.selectedText,
		type: "note",
		color: input.color,
		note: input.note,
		createdAt: now,
		updatedAt: now
	};
}
// src/annotations/annotation-manager.ts
var AnnotationManager = class {
	state;
	events;
	getTextMap;
	defaultColor;
	highlightsEnabled;
	notesEnabled;
	persistence;
	onVisualSync;
	saveTimer = null;
	destroyed = false;
	constructor(options) {
		this.state = options.state;
		this.events = options.events;
		this.getTextMap = options.getTextMap;
		this.defaultColor = options.defaultColor;
		this.highlightsEnabled = options.highlightsEnabled;
		this.notesEnabled = options.notesEnabled;
		this.persistence = options.persistence;
	}
	setVisualSyncCallback(cb) {
		this.onVisualSync = cb;
	}
	async initFromPersistence() {
		if (!this.persistence) {
			this.events.emit("annotationsload", this.getAll());
			return;
		}
		try {
			const loaded = await this.persistence.load(this.state.passageId);
			if (this.destroyed) return;
			this.applyLoadedAnnotations(loaded, false);
			this.events.emit("annotationsload", this.getAll());
		} catch (err) {
			this.events.emit("error", err);
		}
	}
	loadAnnotations(annotations) {
		this.applyLoadedAnnotations(annotations, true);
		this.events.emit("annotationsload", this.getAll());
	}
	applyLoadedAnnotations(annotations, persist) {
		this.state.annotations.clear();
		const textMap = this.getTextMap();
		for (const raw of annotations) {
			if (raw.passageId && raw.passageId !== this.state.passageId) continue;
			const anchored = this.reanchorAnnotation(raw, textMap);
			this.state.annotations.set(anchored.id, anchored);
		}
		this.onVisualSync?.();
		if (persist) this.scheduleSaveAll();
	}
	reanchorAll() {
		const textMap = this.getTextMap();
		for (const [id, ann] of this.state.annotations.entries()) {
			const updated = this.reanchorAnnotation(ann, textMap);
			if (updated.startOffset !== ann.startOffset || updated.endOffset !== ann.endOffset) this.state.annotations.set(id, updated);
		}
		this.onVisualSync?.();
	}
	reanchorAnnotation(ann, textMap) {
		const clampedStart = clamp(ann.startOffset, 0, textMap.charLength);
		const clampedEnd = clamp(ann.endOffset, clampedStart, textMap.charLength);
		if (textMap.slice(clampedStart, clampedEnd) === ann.selectedText || !ann.selectedText) return {
			...ann,
			passageId: this.state.passageId,
			startOffset: clampedStart,
			endOffset: clampedEnd
		};
		const full = textMap.normalizedText;
		const targetUtf16 = textMap.charOffsetToNormUtf16(clampedStart);
		let bestUtf16 = -1;
		let bestDist = 1e400;
		let searchFrom = 0;
		while (searchFrom <= full.length) {
			const found = full.indexOf(ann.selectedText, searchFrom);
			if (found === -1) break;
			const dist = Math.abs(found - targetUtf16);
			if (dist < bestDist) {
				bestDist = dist;
				bestUtf16 = found;
			}
			searchFrom = found + Math.max(1, ann.selectedText.length);
		}
		if (bestUtf16 !== -1) {
			const startOffset = textMap.normUtf16ToCharOffset(bestUtf16);
			const endOffset = textMap.normUtf16ToCharOffset(bestUtf16 + ann.selectedText.length);
			return {
				...ann,
				passageId: this.state.passageId,
				startOffset,
				endOffset
			};
		}
		return {
			...ann,
			passageId: this.state.passageId
		};
	}
	createHighlight(options = {}) {
		if (!this.highlightsEnabled) return null;
		const textMap = this.getTextMap();
		const startOffset = options.startOffset ?? this.state.selection?.startOffset;
		const endOffset = options.endOffset ?? this.state.selection?.endOffset;
		if (startOffset === void 0 || endOffset === void 0) return null;
		const start = clamp(Math.min(startOffset, endOffset), 0, textMap.charLength);
		const end = clamp(Math.max(startOffset, endOffset), 0, textMap.charLength);
		if (end <= start) return null;
		const selectedText = textMap.slice(start, end);
		const color = options.color ?? this.defaultColor;
		for (const existing of this.state.annotations.values()) if (existing.startOffset === start && existing.endOffset === end && existing.type === "highlight") return this.updateAnnotation(existing.id, { color });
		const annotation = buildHighlightAnnotation({
			passageId: this.state.passageId,
			startOffset: start,
			endOffset: end,
			selectedText,
			color
		});
		this.state.annotations.set(annotation.id, annotation);
		this.state.activeAnnotationId = annotation.id;
		this.onVisualSync?.();
		this.events.emit("annotationcreate", { ...annotation });
		this.persistCreate(annotation);
		return { ...annotation };
	}
	createNote(note, options = {}) {
		if (!this.notesEnabled) return null;
		const trimmed = note.trim();
		if (!trimmed) return null;
		if (options.annotationId) return this.updateAnnotation(options.annotationId, {
			note: trimmed,
			type: "note",
			...options.color ? { color: options.color } : {}
		});
		const textMap = this.getTextMap();
		const startOffset = options.startOffset ?? this.state.selection?.startOffset;
		const endOffset = options.endOffset ?? this.state.selection?.endOffset;
		if (startOffset === void 0 || endOffset === void 0) return null;
		const start = clamp(Math.min(startOffset, endOffset), 0, textMap.charLength);
		const end = clamp(Math.max(startOffset, endOffset), 0, textMap.charLength);
		if (end <= start) return null;
		const selectedText = textMap.slice(start, end);
		const color = options.color ?? this.defaultColor;
		const annotation = buildNoteAnnotation({
			passageId: this.state.passageId,
			startOffset: start,
			endOffset: end,
			selectedText,
			note: trimmed,
			color
		});
		this.state.annotations.set(annotation.id, annotation);
		this.state.activeAnnotationId = annotation.id;
		this.onVisualSync?.();
		this.events.emit("annotationcreate", { ...annotation });
		this.persistCreate(annotation);
		return { ...annotation };
	}
	updateAnnotation(id, patch) {
		const existing = this.state.annotations.get(id);
		if (!existing) return null;
		const nextNote = patch.note === null ? void 0 : patch.note !== void 0 ? patch.note.trim() || void 0 : existing.note;
		const nextType = patch.type ?? (patch.note === null ? "highlight" : nextNote ? "note" : existing.type);
		const updated = {
			...existing,
			color: patch.color ?? existing.color,
			note: nextNote,
			type: nextType,
			updatedAt: (/* @__PURE__ */ new Date()).toISOString()
		};
		this.state.annotations.set(id, updated);
		this.onVisualSync?.();
		this.events.emit("annotationupdate", { ...updated });
		this.persistUpdate(updated);
		return { ...updated };
	}
	removeAnnotation(id) {
		const existing = this.state.annotations.get(id);
		if (!existing) return false;
		this.state.annotations.delete(id);
		if (this.state.activeAnnotationId === id) this.state.activeAnnotationId = null;
		this.onVisualSync?.();
		this.events.emit("annotationremove", { ...existing });
		this.persistDelete(id);
		return true;
	}
	getAnnotation(id) {
		const found = this.state.annotations.get(id);
		return found ? { ...found } : null;
	}
	getAll() {
		return [...this.state.annotations.values()].sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset).map((item) => ({ ...item }));
	}
	getNotes() {
		return this.getAll().filter((a) => a.type === "note" || Boolean(a.note));
	}
	getAnnotationsAtOffset(offset) {
		const matches = [];
		for (const ann of this.state.annotations.values()) if (offset >= ann.startOffset && offset < ann.endOffset) matches.push({ ...ann });
		matches.sort((a, b) => {
			const lenA = a.endOffset - a.startOffset;
			const lenB = b.endOffset - b.startOffset;
			if (lenA !== lenB) return lenA - lenB;
			return b.updatedAt.localeCompare(a.updatedAt);
		});
		return matches;
	}
	getAnnotationsOverlapping(startOffset, endOffset) {
		const matches = [];
		for (const ann of this.state.annotations.values()) if (ann.startOffset < endOffset && ann.endOffset > startOffset) matches.push({ ...ann });
		matches.sort((a, b) => a.startOffset - b.startOffset);
		return matches;
	}
	persistCreate(annotation) {
		if (!this.persistence) return;
		if (this.persistence.create) {
			Promise.resolve(this.persistence.create(annotation)).catch((e) => this.events.emit("error", e));
			return;
		}
		this.scheduleSaveAll();
	}
	persistUpdate(annotation) {
		if (!this.persistence) return;
		if (this.persistence.update) {
			Promise.resolve(this.persistence.update(annotation)).catch((e) => this.events.emit("error", e));
			return;
		}
		this.scheduleSaveAll();
	}
	persistDelete(id) {
		if (!this.persistence) return;
		if (this.persistence.delete) {
			Promise.resolve(this.persistence.delete(this.state.passageId, id)).catch((e) => this.events.emit("error", e));
			return;
		}
		this.scheduleSaveAll();
	}
	scheduleSaveAll() {
		if (!this.persistence || this.destroyed) return;
		if (this.saveTimer !== null) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			if (this.destroyed || !this.persistence) return;
			Promise.resolve(this.persistence.save(this.state.passageId, this.getAll())).catch((e) => this.events.emit("error", e));
		}, 50);
	}
	flushPersistence() {
		if (this.saveTimer !== null && this.persistence) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
			Promise.resolve(this.persistence.save(this.state.passageId, this.getAll())).catch((e) => this.events.emit("error", e));
		}
	}
	destroy() {
		this.flushPersistence();
		this.destroyed = true;
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
	}
};
// src/selection/selection-geometry.ts
function makeRect(left, top, width, height) {
	if (typeof DOMRect === "function") return new DOMRect(left, top, width, height);
	return {
		x: left,
		y: top,
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		toJSON() {
			return {
				x: left,
				y: top,
				left,
				top,
				width,
				height,
				right: left + width,
				bottom: top + height
			};
		}
	};
}
/**
* Extracts visible client rects for a Range and merges horizontally adjacent/overlapping
* fragments on the same visual line.
*/
function getSelectionClientRects(range) {
	if (typeof range.getClientRects !== "function") return [];
	const raw = range.getClientRects();
	const filtered = [];
	for (let i = 0; i < raw.length; i += 1) {
		const r = raw[i];
		if (r.width >= .5 && r.height >= .5) filtered.push(r);
	}
	if (filtered.length <= 1) return filtered;
	filtered.sort((a, b) => {
		const lineDiff = a.top - b.top;
		if (Math.abs(lineDiff) > 3) return lineDiff;
		return a.left - b.left;
	});
	const merged = [];
	let current = filtered[0];
	for (let i = 1; i < filtered.length; i += 1) {
		const next = filtered[i];
		const sameLine = Math.abs(current.top - next.top) <= 3 && Math.abs(current.bottom - next.bottom) <= 3;
		const touches = next.left <= current.right + 1.5;
		if (sameLine && touches) {
			const left = Math.min(current.left, next.left);
			const top = Math.min(current.top, next.top);
			const right = Math.max(current.right, next.right);
			const bottom = Math.max(current.bottom, next.bottom);
			current = makeRect(left, top, right - left, bottom - top);
		} else {
			merged.push(current);
			current = next;
		}
	}
	merged.push(current);
	return merged;
}
function getSelectionBoundingRect(rects) {
	if (rects.length === 0) return null;
	let left = 1e400;
	let top = 1e400;
	let right = -1e400;
	let bottom = -1e400;
	for (const r of rects) {
		if (r.left < left) left = r.left;
		if (r.top < top) top = r.top;
		if (r.right > right) right = r.right;
		if (r.bottom > bottom) bottom = r.bottom;
	}
	if (!Number.isFinite(left)) return null;
	return makeRect(left, top, right - left, bottom - top);
}
function getHandleAnchorPoints(rects) {
	if (rects.length === 0) return null;
	const first = rects[0];
	const last = rects[rects.length - 1];
	return {
		startPoint: {
			x: first.left,
			y: first.bottom,
			height: first.height
		},
		endPoint: {
			x: last.right,
			y: last.bottom,
			height: last.height
		}
	};
}
// src/text/range-factory.ts
/**
* Creates a DOM Range corresponding to normalized passage offsets `[startOffset, endOffset)`.
*/
function createRangeFromOffsets(textMap, startOffset, endOffset) {
	if (typeof document === "undefined") return null;
	const start = Math.max(0, Math.min(startOffset, textMap.charLength));
	const end = Math.max(start, Math.min(endOffset, textMap.charLength));
	if (start === end) return null;
	const startPoint = textMap.charOffsetToDomPoint(start, "start");
	const endPoint = textMap.charOffsetToDomPoint(end, "end");
	if (!startPoint || !endPoint) return null;
	try {
		const range = document.createRange();
		range.setStart(startPoint.node, startPoint.offset);
		range.setEnd(endPoint.node, endPoint.offset);
		return range;
	} catch {
		return null;
	}
}
/**
* Creates a collapsed DOM Range at a single normalized passage offset.
*/
function createCollapsedRangeAtOffset(textMap, offset, bias = "start") {
	if (typeof document === "undefined") return null;
	const clamped = Math.max(0, Math.min(offset, textMap.charLength));
	const point = textMap.charOffsetToDomPoint(clamped, bias);
	if (!point) return null;
	try {
		const range = document.createRange();
		range.setStart(point.node, point.offset);
		range.collapse(true);
		return range;
	} catch {
		return null;
	}
}
// src/utils/styles.ts
const STYLE_ELEMENT_ID = "tse-engine-styles";
let styleRefCount = 0;
const HIGHLIGHT_COLOR_PALETTE = {
	yellow: {
		bg: "rgba(253, 224, 71, 0.55)",
		overlay: "rgba(253, 224, 71, 0.42)",
		border: "#eab308",
		text: "inherit",
		label: "Yellow"
	},
	green: {
		bg: "rgba(134, 239, 172, 0.55)",
		overlay: "rgba(134, 239, 172, 0.42)",
		border: "#22c55e",
		text: "inherit",
		label: "Green"
	},
	blue: {
		bg: "rgba(147, 197, 253, 0.55)",
		overlay: "rgba(147, 197, 253, 0.42)",
		border: "#3b82f6",
		text: "inherit",
		label: "Blue"
	},
	pink: {
		bg: "rgba(249, 168, 212, 0.55)",
		overlay: "rgba(249, 168, 212, 0.42)",
		border: "#ec4899",
		text: "inherit",
		label: "Pink"
	},
	purple: {
		bg: "rgba(216, 180, 254, 0.55)",
		overlay: "rgba(216, 180, 254, 0.42)",
		border: "#a855f7",
		text: "inherit",
		label: "Purple"
	}
};
const dynamicCustomColorRules = /* @__PURE__ */ new Set();
function sanitizeColorKey(color) {
	return color.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
}
function resolveHighlightColor(color = "yellow") {
	const preset = HIGHLIGHT_COLOR_PALETTE[color];
	if (preset) return {
		key: color,
		bg: preset.bg,
		overlay: preset.overlay,
		border: preset.border
	};
	return {
		key: sanitizeColorKey(color),
		bg: color,
		overlay: color,
		border: color
	};
}
function ensureCustomHighlightRule(color) {
	if (typeof document === "undefined" || HIGHLIGHT_COLOR_PALETTE[color]) return;
	const key = sanitizeColorKey(color);
	if (dynamicCustomColorRules.has(key)) return;
	const styleEl = document.getElementById(STYLE_ELEMENT_ID);
	if (!styleEl) return;
	dynamicCustomColorRules.add(key);
	styleEl.textContent += `\n::highlight(tse-hl-${key}) { background-color: ${color}; }\n`;
}
const ENGINE_CSS = `
.custom-selectable,
.tse-selectable {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
}

.custom-selectable.tse-touch-selecting,
.tse-selectable.tse-touch-selecting {
  touch-action: none;
}

.custom-selectable input,
.custom-selectable textarea,
.custom-selectable [contenteditable="true"],
.tse-selectable input,
.tse-selectable textarea,
.tse-selectable [contenteditable="true"] {
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
}

.tse-host-relative {
  position: relative;
}

.tse-overlay-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
}

.tse-selection-rect {
  position: absolute;
  background-color: rgba(59, 130, 246, 0.28);
  border-radius: 2px;
  pointer-events: none;
}

.tse-highlight-rect {
  position: absolute;
  border-radius: 2px;
  pointer-events: none;
}

.tse-note-underline {
  position: absolute;
  height: 2px;
  pointer-events: none;
  border-bottom: 2px dashed #b45309;
}

.tse-note-badge {
  position: absolute;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  background: #f59e0b;
  color: #111827;
  font-size: 9px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  pointer-events: none;
  transform: translate(2px, -6px);
}

::highlight(tse-selection) {
  background-color: rgba(59, 130, 246, 0.3);
}

::highlight(tse-hl-yellow) {
  background-color: rgba(253, 224, 71, 0.55);
}

::highlight(tse-hl-green) {
  background-color: rgba(134, 239, 172, 0.55);
}

::highlight(tse-hl-blue) {
  background-color: rgba(147, 197, 253, 0.55);
}

::highlight(tse-hl-pink) {
  background-color: rgba(249, 168, 212, 0.55);
}

::highlight(tse-hl-purple) {
  background-color: rgba(216, 180, 254, 0.55);
}

::highlight(tse-note-underline) {
  text-decoration: underline wavy #d97706 1.5px;
  text-underline-offset: 3px;
}

.tse-handles-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
}

.tse-handle {
  position: fixed;
  top: 0;
  left: 0;
  width: 44px;
  height: 44px;
  pointer-events: auto;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  cursor: grab;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  background: transparent;
  border: none;
  padding: 0;
  margin: 0;
  outline: none;
}

.tse-handle:active {
  cursor: grabbing;
}

.tse-handle-knob {
  width: 18px;
  height: 18px;
  background: #2563eb;
  border: 2px solid #ffffff;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.35);
  pointer-events: none;
}

.tse-handle[data-tse-handle="start"] .tse-handle-knob {
  border-radius: 50% 0 50% 50%;
  transform: rotate(45deg);
  margin-top: 2px;
}

.tse-handle[data-tse-handle="end"] .tse-handle-knob {
  border-radius: 0 50% 50% 50%;
  transform: rotate(-45deg);
  margin-top: 2px;
}

.tse-handle:focus-visible .tse-handle-knob {
  outline: 2px solid #1d4ed8;
  outline-offset: 2px;
}

.tse-toolbar-host {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483645;
  color-scheme: dark;
  background: rgba(15, 17, 23, 0.94);
  -webkit-backdrop-filter: blur(20px) saturate(160%);
  backdrop-filter: blur(20px) saturate(160%);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 9999px;
  box-shadow:
    0 18px 40px -10px rgba(0, 0, 0, 0.5),
    0 6px 14px -4px rgba(0, 0, 0, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
  padding: 4px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 12.5px;
  line-height: 1;
  max-width: calc(100vw - 16px);
  box-sizing: border-box;
  -webkit-user-select: none;
  user-select: none;
  touch-action: manipulation;
  transform-origin: bottom center;
}

.tse-toolbar-host[data-placement="below"] {
  transform-origin: top center;
}

.tse-toolbar-host[data-tse-mode="note"],
.tse-toolbar-host[data-tse-mode="custom"] {
  border-radius: 16px;
  padding: 8px;
}

@media (prefers-reduced-motion: no-preference) {
  .tse-toolbar-host[data-tse-open="true"] {
    animation: tse-toolbar-pop 140ms ease-out both;
    animation: tse-toolbar-pop 240ms linear(0, 0.45 15%, 1.06 42%, 0.98 70%, 1) both;
  }
}

@keyframes tse-toolbar-pop {
  from {
    opacity: 0;
    scale: 0.93;
  }
  to {
    opacity: 1;
    scale: 1;
  }
}

.tse-toolbar-row {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
  scroll-snap-type: x proximity;
}

.tse-toolbar-row::-webkit-scrollbar {
  display: none;
}

.tse-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.tse-toolbar-sep {
  display: inline-block;
  flex: none;
  width: 0;
  height: 16px;
  margin: 0 4px;
  border-inline-start: 1px solid rgba(255, 255, 255, 0.14);
}

.tse-toolbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-inline-size: 30px;
  min-block-size: 30px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 9999px;
  background: transparent;
  color: rgba(248, 250, 252, 0.9);
  font: inherit;
  font-weight: 500;
  letter-spacing: -0.005em;
  cursor: pointer;
  white-space: nowrap;
  scroll-snap-align: center;
}

.tse-toolbar-btn--icon {
  padding: 0;
  min-inline-size: 30px;
}

.tse-toolbar-icon {
  flex: none;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .tse-toolbar-btn {
    transition:
      background-color 140ms ease,
      color 140ms ease,
      box-shadow 140ms ease,
      scale 120ms ease;
  }
}

@media (hover: hover) {
  .tse-toolbar-btn:hover:not([aria-disabled="true"]) {
    background: rgba(255, 255, 255, 0.11);
    color: #ffffff;
  }
  .tse-toolbar-btn--danger:hover:not([aria-disabled="true"]) {
    background: rgba(244, 63, 94, 0.18);
    color: #fecdd3;
  }
}

.tse-toolbar-btn:active:not([aria-disabled="true"]) {
  scale: 0.94;
}

.tse-toolbar-btn--highlight[aria-pressed="true"] {
  background: rgba(255, 255, 255, 0.16);
  background: color-mix(in oklab, var(--tse-active-accent, #eab308) 22%, rgba(255, 255, 255, 0.08));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.28);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tse-active-accent, #eab308) 55%, transparent);
  color: #ffffff;
}

.tse-toolbar-btn--highlight[aria-pressed="true"] .tse-toolbar-icon {
  color: var(--tse-active-accent, #facc15);
}

.tse-toolbar-btn--has-note {
  background: rgba(251, 191, 36, 0.14);
  color: #fde68a;
}

.tse-toolbar-btn--has-note .tse-toolbar-icon {
  color: #fbbf24;
}

.tse-toolbar-btn[aria-disabled="true"] {
  opacity: 0.45;
  cursor: not-allowed;
}

.tse-toolbar-btn:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 2px;
}

.tse-toolbar-btn--danger {
  color: #fda4af;
}

.tse-toolbar-btn--muted {
  color: rgba(248, 250, 252, 0.68);
}

@media (max-width: 320px) {
  .tse-toolbar-row .tse-toolbar-label {
    display: none;
  }
  .tse-toolbar-row .tse-toolbar-btn {
    padding: 0;
    min-inline-size: 32px;
  }
  .tse-toolbar-sep {
    margin: 0 2px;
  }
}

@media (pointer: coarse) {
  .tse-toolbar-btn {
    min-inline-size: 36px;
    min-block-size: 36px;
  }
  .tse-note-hint {
    display: none;
  }
}

.tse-note-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(300px, calc(100vw - 32px));
}

.tse-note-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.tse-note-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: rgba(248, 250, 252, 0.92);
}

.tse-note-title .tse-toolbar-icon {
  color: #fbbf24;
}

.tse-note-hint {
  font-size: 11px;
  color: rgba(248, 250, 252, 0.48);
}

.tse-note-textarea {
  width: 100%;
  min-height: 76px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.06);
  color: #f8fafc;
  font: inherit;
  font-size: 13px;
  line-height: 1.45;
  resize: vertical;
  box-sizing: border-box;
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
}

.tse-note-textarea::placeholder {
  color: rgba(248, 250, 252, 0.42);
}

.tse-note-textarea:focus-visible {
  outline: none;
  border-color: rgba(96, 165, 250, 0.8);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.22);
}

.tse-note-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.tse-toolbar-btn--primary {
  background: #3b82f6;
  color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

@media (hover: hover) {
  .tse-toolbar-btn--primary:hover:not([aria-disabled="true"]) {
    background: #2563eb;
    color: #ffffff;
  }
}

.tse-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (forced-colors: active) {
  .tse-toolbar-host {
    background: Canvas;
    color: CanvasText;
    border-color: ButtonText;
    backdrop-filter: none;
  }
  .tse-toolbar-sep {
    border-inline-start-color: ButtonText;
  }
  .tse-toolbar-btn {
    color: ButtonText;
    border-color: transparent;
  }
  .tse-toolbar-btn[aria-pressed="true"] {
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }
  .tse-handle-knob {
    background: Highlight;
    border-color: Canvas;
    forced-color-adjust: none;
  }
  .tse-selection-rect {
    background-color: Highlight;
    opacity: 0.35;
    forced-color-adjust: none;
  }
  .tse-highlight-rect {
    outline: 1px solid Highlight;
    opacity: 0.45;
    forced-color-adjust: none;
  }
  .tse-note-underline {
    border-bottom-color: Highlight;
    forced-color-adjust: none;
  }
  .tse-note-badge {
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }
}
`;
function acquireEngineStyles() {
	if (typeof document === "undefined") return () => {};
	styleRefCount += 1;
	if (!document.getElementById(STYLE_ELEMENT_ID)) {
		const style = document.createElement("style");
		style.id = STYLE_ELEMENT_ID;
		style.setAttribute("data-tse-ignore", "true");
		style.textContent = ENGINE_CSS;
		document.head.appendChild(style);
	}
	let released = false;
	return () => {
		if (released) return;
		released = true;
		styleRefCount = Math.max(0, styleRefCount - 1);
		if (styleRefCount === 0) {
			document.getElementById(STYLE_ELEMENT_ID)?.remove();
			dynamicCustomColorRules.clear();
		}
	};
}
// src/rendering/highlight-renderer.ts
var HighlightRenderer = class {
	overlayManager;
	getTextMap;
	constructor(overlayManager, getTextMap) {
		this.overlayManager = overlayManager;
		this.getTextMap = getTextMap;
	}
	render(annotations, defaultColor = "yellow") {
		const textMap = this.getTextMap();
		const groups = /* @__PURE__ */ new Map();
		const noteEntries = [];
		for (const ann of annotations) {
			if (ann.endOffset <= ann.startOffset) continue;
			const range = createRangeFromOffsets(textMap, ann.startOffset, ann.endOffset);
			if (!range) continue;
			const rects = this.overlayManager.useCustomHighlight ? [] : getSelectionClientRects(range);
			const key = resolveHighlightColor(ann.color ?? defaultColor).key;
			let bucket = groups.get(key);
			if (!bucket) {
				bucket = {
					ranges: [],
					rects: []
				};
				groups.set(key, bucket);
			}
			bucket.ranges.push(range);
			if (rects.length > 0) bucket.rects.push(...rects);
			if (ann.type === "note" || ann.note && ann.note.trim().length > 0) noteEntries.push({
				range,
				rects
			});
		}
		this.overlayManager.setHighlightGroups(groups, noteEntries);
	}
};
// src/rendering/overlay-manager.ts
/**
* Coordinates CSS Custom Highlight API registration across multiple independent passage instances
* so one instance clearing or updating its ranges never clobbers another instance's highlights.
*/
var CustomHighlightCoordinator = class {
	buckets = /* @__PURE__ */ new Map();
	set(key, instanceId, ranges, priority = 0) {
		const cssAny = typeof CSS !== "undefined" ? CSS : null;
		if (!cssAny?.highlights || typeof Highlight === "undefined") return;
		let instanceMap = this.buckets.get(key);
		if (!instanceMap) {
			instanceMap = /* @__PURE__ */ new Map();
			this.buckets.set(key, instanceMap);
		}
		if (ranges.length === 0) instanceMap.delete(instanceId);
		else instanceMap.set(instanceId, ranges);
		const merged = [];
		for (const arr of instanceMap.values()) for (const r of arr) merged.push(r);
		if (merged.length === 0) cssAny.highlights.delete(key);
		else {
			const hl = new Highlight(...merged);
			hl.priority = priority;
			cssAny.highlights.set(key, hl);
		}
	}
	clearInstance(instanceId) {
		const cssAny = typeof CSS !== "undefined" ? CSS : null;
		for (const [key, instanceMap] of this.buckets.entries()) {
			if (!instanceMap.has(instanceId)) continue;
			instanceMap.delete(instanceId);
			if (!cssAny?.highlights || typeof Highlight === "undefined") continue;
			const merged = [];
			for (const arr of instanceMap.values()) for (const r of arr) merged.push(r);
			if (merged.length === 0) cssAny.highlights.delete(key);
			else {
				const hl = new Highlight(...merged);
				cssAny.highlights.set(key, hl);
			}
		}
	}
};
const coordinator = new CustomHighlightCoordinator();
function supportsCustomHighlightApi() {
	return typeof CSS !== "undefined" && "highlights" in CSS && Boolean(CSS.highlights) && typeof Highlight !== "undefined";
}
/**
* Detects WebKit engines (Safari, iPadOS/iOS browsers including WKWebView/CriOS, and Playwright WebKit)
* where `::highlight()` is suppressed inside `user-select: none` containers (WebKit Bug #278455).
*/
function isWebKitBrowser() {
	if (typeof navigator === "undefined") return false;
	const ua = navigator.userAgent || "";
	if (/jsdom/i.test(ua)) return false;
	if (/iPad|iPhone|iPod/i.test(ua) || /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) return true;
	const hasAppleWebKit = /AppleWebKit\//i.test(ua);
	const isNonWebKitEngine = /Chrome\/|Chromium\/|Edg\/|OPR\/|Android|Firefox\//i.test(ua);
	return hasAppleWebKit && !isNonWebKitEngine;
}
function hasUserSelectNone(container) {
	if (container.classList.contains("tse-selectable") || container.classList.contains("custom-selectable")) return true;
	const inlineStyle = container.style;
	if (inlineStyle.userSelect === "none" || inlineStyle.webkitUserSelect === "none") return true;
	if (typeof getComputedStyle === "function") {
		const computed = getComputedStyle(container);
		if ((computed.userSelect || computed.getPropertyValue("-webkit-user-select") || computed.getPropertyValue("user-select")) === "none") return true;
	}
	return false;
}
var OverlayManager = class {
	container;
	instanceId;
	useCustomHighlight;
	overlayLayer = null;
	highlightBucket = null;
	selectionBucket = null;
	addedRelativeClass = false;
	registeredHighlightKeys = /* @__PURE__ */ new Set();
	constructor(container, instanceId, renderMode = "auto", options = {}) {
		this.container = container;
		this.instanceId = instanceId;
		if (renderMode === "custom-highlight") this.useCustomHighlight = supportsCustomHighlightApi();
		else if (renderMode === "overlay") this.useCustomHighlight = false;
		else {
			const userSelectDisabled = options.selectionEnabled === true || hasUserSelectNone(container);
			if (isWebKitBrowser() && userSelectDisabled) this.useCustomHighlight = false;
			else this.useCustomHighlight = supportsCustomHighlightApi();
		}
	}
	ensureOverlayLayer() {
		if (!this.overlayLayer) {
			if (typeof getComputedStyle === "function") {
				if (getComputedStyle(this.container).position === "static") {
					this.container.classList.add("tse-host-relative");
					this.addedRelativeClass = true;
				}
			}
			const layer = markEngineIgnore(document.createElement("div"));
			layer.className = "tse-overlay-layer";
			layer.setAttribute("aria-hidden", "true");
			const highlights = markEngineIgnore(document.createElement("div"));
			const selection = markEngineIgnore(document.createElement("div"));
			layer.append(highlights, selection);
			this.container.appendChild(layer);
			this.overlayLayer = layer;
			this.highlightBucket = highlights;
			this.selectionBucket = selection;
		}
		return {
			highlights: this.highlightBucket,
			selection: this.selectionBucket
		};
	}
	toContainerLocalRect(rect) {
		const cRect = this.container.getBoundingClientRect();
		return {
			left: rect.left - cRect.left - this.container.clientLeft + this.container.scrollLeft,
			top: rect.top - cRect.top - this.container.clientTop + this.container.scrollTop,
			width: rect.width,
			height: rect.height
		};
	}
	setSelectionRanges(ranges, rects) {
		if (this.useCustomHighlight) {
			this.registeredHighlightKeys.add("tse-selection");
			coordinator.set("tse-selection", this.instanceId, ranges, 10);
			if (this.selectionBucket) this.selectionBucket.replaceChildren();
			return;
		}
		const { selection } = this.ensureOverlayLayer();
		const frag = document.createDocumentFragment();
		for (const r of rects) {
			const local = this.toContainerLocalRect(r);
			const div = markEngineIgnore(document.createElement("div"));
			div.className = "tse-selection-rect";
			div.style.left = `${local.left}px`;
			div.style.top = `${local.top}px`;
			div.style.width = `${local.width}px`;
			div.style.height = `${local.height}px`;
			frag.appendChild(div);
		}
		selection.replaceChildren(frag);
	}
	setHighlightGroups(groupsByColor, noteEntries) {
		if (this.useCustomHighlight) {
			for (const prevKey of this.registeredHighlightKeys) {
				if (prevKey === "tse-selection") continue;
				if (prevKey === "tse-note-underline") {
					if (noteEntries.length === 0) coordinator.set(prevKey, this.instanceId, [], 5);
					continue;
				}
				const colorName = prevKey.slice(7);
				if (!groupsByColor.has(colorName)) coordinator.set(prevKey, this.instanceId, [], 1);
			}
			for (const [color, data] of groupsByColor.entries()) {
				const resolved = resolveHighlightColor(color);
				ensureCustomHighlightRule(color);
				const key = `tse-hl-${resolved.key}`;
				this.registeredHighlightKeys.add(key);
				coordinator.set(key, this.instanceId, data.ranges, 1);
			}
			const noteRanges = noteEntries.map((n) => n.range);
			this.registeredHighlightKeys.add("tse-note-underline");
			coordinator.set("tse-note-underline", this.instanceId, noteRanges, 5);
			if (this.highlightBucket) this.highlightBucket.replaceChildren();
			return;
		}
		const { highlights } = this.ensureOverlayLayer();
		const frag = document.createDocumentFragment();
		for (const [color, data] of groupsByColor.entries()) {
			const resolved = resolveHighlightColor(color);
			for (const r of data.rects) {
				const local = this.toContainerLocalRect(r);
				const div = markEngineIgnore(document.createElement("div"));
				div.className = "tse-highlight-rect";
				div.style.backgroundColor = resolved.overlay;
				div.style.left = `${local.left}px`;
				div.style.top = `${local.top}px`;
				div.style.width = `${local.width}px`;
				div.style.height = `${local.height}px`;
				frag.appendChild(div);
			}
		}
		for (const entry of noteEntries) {
			for (const r of entry.rects) {
				const local = this.toContainerLocalRect(r);
				const line = markEngineIgnore(document.createElement("div"));
				line.className = "tse-note-underline";
				line.style.left = `${local.left}px`;
				line.style.top = `${local.top + local.height - 1}px`;
				line.style.width = `${local.width}px`;
				frag.appendChild(line);
			}
			const lastRect = entry.rects[entry.rects.length - 1];
			if (lastRect) {
				const local = this.toContainerLocalRect(lastRect);
				const badge = markEngineIgnore(document.createElement("div"));
				badge.className = "tse-note-badge";
				badge.textContent = "N";
				badge.style.left = `${local.left + local.width}px`;
				badge.style.top = `${local.top}px`;
				frag.appendChild(badge);
			}
		}
		highlights.replaceChildren(frag);
	}
	destroy() {
		coordinator.clearInstance(this.instanceId);
		this.registeredHighlightKeys.clear();
		this.overlayLayer?.remove();
		this.overlayLayer = null;
		this.highlightBucket = null;
		this.selectionBucket = null;
		if (this.addedRelativeClass) {
			this.container.classList.remove("tse-host-relative");
			this.addedRelativeClass = false;
		}
	}
};
// src/rendering/selection-renderer.ts
var SelectionRenderer = class {
	overlayManager;
	handles;
	getTextMap;
	constructor(overlayManager, handles, getTextMap) {
		this.overlayManager = overlayManager;
		this.handles = handles;
		this.getTextMap = getTextMap;
	}
	render(selection, showHandles = true) {
		if (!selection || selection.endOffset <= selection.startOffset) {
			this.overlayManager.setSelectionRanges([], []);
			this.handles?.hide();
			return {
				range: null,
				rects: [],
				boundingRect: null
			};
		}
		const range = createRangeFromOffsets(this.getTextMap(), selection.startOffset, selection.endOffset);
		if (!range) {
			this.overlayManager.setSelectionRanges([], []);
			this.handles?.hide();
			return {
				range: null,
				rects: [],
				boundingRect: null
			};
		}
		const rects = getSelectionClientRects(range);
		const boundingRect = getSelectionBoundingRect(rects);
		this.overlayManager.setSelectionRanges([range], rects);
		if (this.handles && showHandles) {
			const anchors = getHandleAnchorPoints(rects);
			const clipRect = this.getEffectiveClipRect();
			this.handles.update(anchors, clipRect);
		} else this.handles?.hide();
		return {
			range,
			rects,
			boundingRect
		};
	}
	getEffectiveClipRect() {
		const container = this.overlayManager.container;
		const style = typeof getComputedStyle === "function" ? getComputedStyle(container) : null;
		if (!style) return null;
		if (style.overflowY === "auto" || style.overflowY === "scroll" || style.overflowY === "hidden") return container.getBoundingClientRect();
		return null;
	}
};
// src/selection/gesture-recognizer.ts
const DRAG_THRESHOLD_PX = 4;
const LONG_PRESS_DRAG_THRESHOLD_PX = 8;
var GestureRecognizer = class {
	options;
	activePointerId = null;
	activePointerType = "";
	startX = 0;
	startY = 0;
	lastX = 0;
	lastY = 0;
	dragRefX = 0;
	dragRefY = 0;
	startTarget = null;
	longPressTimer = null;
	longPressFired = false;
	pointerDragging = false;
	touchDragging = false;
	cancelled = false;
	suppressClickUntil = 0;
	lastPointerTypeWasTouch = false;
	constructor(options) {
		this.options = options;
	}
	get wasLastPointerTouch() {
		return this.lastPointerTypeWasTouch;
	}
	get isGestureActive() {
		return this.longPressFired || this.pointerDragging || this.touchDragging;
	}
	shouldSuppressClick() {
		return Date.now() <= this.suppressClickUntil;
	}
	handlePointerDown(e) {
		if (e.pointerType === "mouse" && e.button !== 0) return;
		this.lastPointerTypeWasTouch = e.pointerType !== "mouse";
		if (this.activePointerId !== null && e.pointerId !== this.activePointerId) {
			const isMultiTouch = this.activePointerType === "touch" && e.pointerType === "touch";
			if (this.longPressFired || this.pointerDragging || this.touchDragging) this.finishInterruptedGesture(e);
			else this.cancelActiveGesture();
			if (isMultiTouch) return;
		}
		this.resetGestureState();
		this.activePointerId = e.pointerId;
		this.activePointerType = e.pointerType || "mouse";
		this.startX = e.clientX;
		this.startY = e.clientY;
		this.lastX = e.clientX;
		this.lastY = e.clientY;
		this.dragRefX = e.clientX;
		this.dragRefY = e.clientY;
		this.startTarget = e.target;
		if (this.activePointerType !== "mouse") {
			const point = {
				clientX: e.clientX,
				clientY: e.clientY,
				pointerId: e.pointerId,
				pointerType: this.activePointerType,
				target: e.target
			};
			this.longPressTimer = setTimeout(() => {
				this.longPressTimer = null;
				if (this.cancelled || this.activePointerId !== point.pointerId) return;
				if (this.options.onLongPress(point)) {
					this.longPressFired = true;
					this.dragRefX = this.lastX;
					this.dragRefY = this.lastY;
					this.suppressClickUntil = Date.now() + 600;
					if (this.activePointerType === "touch") this.options.onTouchSelectingChange?.(true);
				}
			}, this.options.longPressDuration);
		}
	}
	handlePointerMove(e) {
		if (this.activePointerId !== e.pointerId || this.cancelled) return;
		this.lastX = e.clientX;
		this.lastY = e.clientY;
		if (this.longPressFired) {
			this.handlePostLongPressMove(e);
			return;
		}
		const dx = e.clientX - this.startX;
		const dy = e.clientY - this.startY;
		const distance = Math.hypot(dx, dy);
		if (this.activePointerType === "touch") {
			if (this.longPressTimer !== null && distance > this.options.movementTolerance) {
				this.clearLongPressTimer();
				this.cancelled = true;
			}
			return;
		}
		if (this.activePointerType === "mouse" && !this.options.desktopDragSelection) return;
		if (!this.pointerDragging) {
			if (distance >= DRAG_THRESHOLD_PX) {
				this.clearLongPressTimer();
				this.pointerDragging = true;
				this.suppressClickUntil = Date.now() + 300;
				this.options.onCapturePointer?.(e.pointerId);
				this.options.onDragStart({
					clientX: this.startX,
					clientY: this.startY,
					pointerId: e.pointerId,
					pointerType: this.activePointerType,
					target: this.startTarget
				});
				this.options.onDragMove({
					clientX: e.clientX,
					clientY: e.clientY,
					pointerId: e.pointerId,
					pointerType: this.activePointerType,
					target: e.target
				});
			}
		} else this.options.onDragMove({
			clientX: e.clientX,
			clientY: e.clientY,
			pointerId: e.pointerId,
			pointerType: this.activePointerType,
			target: e.target
		});
	}
	handlePointerUp(e) {
		if (this.activePointerId !== e.pointerId) return;
		const wasLongPress = this.longPressFired;
		const wasPointerDragging = this.pointerDragging;
		const wasTouchDragging = this.touchDragging;
		const wasCancelled = this.cancelled;
		const pointerType = this.activePointerType;
		this.clearLongPressTimer();
		this.activePointerId = null;
		this.options.onReleasePointer?.(e.pointerId);
		this.options.onTouchSelectingChange?.(false);
		if (wasCancelled) {
			this.resetGestureState();
			return;
		}
		if (wasLongPress) {
			this.suppressClickUntil = Date.now() + 450;
			if (wasTouchDragging) this.options.onDragEnd({
				clientX: e.clientX,
				clientY: e.clientY,
				pointerId: e.pointerId,
				pointerType,
				target: e.target
			});
			this.resetGestureState();
			return;
		}
		if (wasPointerDragging) {
			this.suppressClickUntil = Date.now() + 250;
			this.options.onDragEnd({
				clientX: e.clientX,
				clientY: e.clientY,
				pointerId: e.pointerId,
				pointerType,
				target: e.target
			});
			this.resetGestureState();
			return;
		}
		if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) <= this.options.movementTolerance) this.options.onTap({
			clientX: e.clientX,
			clientY: e.clientY,
			pointerId: e.pointerId,
			pointerType,
			target: e.target
		}, e);
		this.resetGestureState();
	}
	handlePointerCancel(e) {
		if (this.activePointerId !== e.pointerId) return;
		if (this.longPressFired) {
			this.finishInterruptedGesture(e);
			return;
		}
		this.cancelActiveGesture();
	}
	handleWindowBlur() {
		if (this.activePointerId === null) return;
		if (this.longPressFired || this.pointerDragging || this.touchDragging) {
			this.finishInterruptedGesture();
			return;
		}
		this.cancelActiveGesture();
	}
	handleDoubleClick(e) {
		if (!this.options.doubleClickWordSelection) return;
		this.options.onDoubleClick({
			clientX: e.clientX,
			clientY: e.clientY,
			target: e.target
		});
	}
	cancelActiveGesture() {
		const hadActive = this.pointerDragging || this.touchDragging || this.longPressFired;
		const prevPointerId = this.activePointerId;
		this.clearLongPressTimer();
		this.cancelled = true;
		this.activePointerId = null;
		this.pointerDragging = false;
		this.touchDragging = false;
		this.longPressFired = false;
		if (prevPointerId !== null) this.options.onReleasePointer?.(prevPointerId);
		this.options.onTouchSelectingChange?.(false);
		if (hadActive) this.options.onDragCancel();
	}
	destroy() {
		this.clearLongPressTimer();
		if (this.activePointerId !== null) this.options.onReleasePointer?.(this.activePointerId);
		this.options.onTouchSelectingChange?.(false);
		this.activePointerId = null;
		this.resetGestureState();
	}
	handlePostLongPressMove(e) {
		const distance = Math.hypot(e.clientX - this.dragRefX, e.clientY - this.dragRefY);
		if (!this.touchDragging) {
			if (distance >= LONG_PRESS_DRAG_THRESHOLD_PX) {
				this.touchDragging = true;
				this.suppressClickUntil = Date.now() + 600;
				this.options.onCapturePointer?.(e.pointerId);
				this.options.onDragStart({
					clientX: this.dragRefX,
					clientY: this.dragRefY,
					pointerId: e.pointerId,
					pointerType: this.activePointerType,
					target: this.startTarget,
					fromLongPress: true
				});
				this.options.onDragMove({
					clientX: e.clientX,
					clientY: e.clientY,
					pointerId: e.pointerId,
					pointerType: this.activePointerType,
					target: e.target
				});
			}
		} else this.options.onDragMove({
			clientX: e.clientX,
			clientY: e.clientY,
			pointerId: e.pointerId,
			pointerType: this.activePointerType,
			target: e.target
		});
	}
	finishInterruptedGesture(e) {
		const wasDragging = this.touchDragging || this.pointerDragging;
		const pointerType = this.activePointerType;
		const pointerId = this.activePointerId ?? e?.pointerId ?? 0;
		this.clearLongPressTimer();
		this.activePointerId = null;
		this.longPressFired = false;
		this.touchDragging = false;
		this.pointerDragging = false;
		this.cancelled = true;
		this.suppressClickUntil = Date.now() + 450;
		this.options.onReleasePointer?.(pointerId);
		this.options.onTouchSelectingChange?.(false);
		if (wasDragging) this.options.onDragEnd({
			clientX: this.lastX,
			clientY: this.lastY,
			pointerId,
			pointerType,
			target: e?.target ?? this.startTarget
		});
	}
	clearLongPressTimer() {
		if (this.longPressTimer !== null) {
			clearTimeout(this.longPressTimer);
			this.longPressTimer = null;
		}
	}
	resetGestureState() {
		this.clearLongPressTimer();
		this.longPressFired = false;
		this.pointerDragging = false;
		this.touchDragging = false;
		this.cancelled = false;
		this.startTarget = null;
	}
};
// src/selection/pointer-controller.ts
var PointerController = class {
	container;
	suppressContextMenu;
	recognizer;
	cleanups = [];
	enabled;
	capturedPointerId = null;
	constructor(options) {
		this.container = options.container;
		this.enabled = options.enabled;
		this.suppressContextMenu = options.suppressContextMenu;
		this.recognizer = new GestureRecognizer({
			longPressDuration: options.longPressDuration,
			movementTolerance: options.movementTolerance,
			desktopDragSelection: options.desktopDragSelection,
			doubleClickWordSelection: options.doubleClickWordSelection,
			onLongPress: options.onLongPress,
			onDragStart: options.onDragStart,
			onDragMove: options.onDragMove,
			onDragEnd: options.onDragEnd,
			onDragCancel: options.onDragCancel,
			onDoubleClick: options.onDoubleClick,
			onTap: options.onTap,
			onTouchSelectingChange: (active) => {
				this.container.classList.toggle("tse-touch-selecting", active);
			},
			onCapturePointer: (pointerId) => {
				this.capturedPointerId = pointerId;
				try {
					if (typeof this.container.setPointerCapture === "function") this.container.setPointerCapture(pointerId);
				} catch {}
			},
			onReleasePointer: (pointerId) => {
				if (this.capturedPointerId === pointerId) this.capturedPointerId = null;
				try {
					if (typeof this.container.hasPointerCapture === "function" && this.container.hasPointerCapture(pointerId)) this.container.releasePointerCapture(pointerId);
				} catch {}
			}
		});
		if (this.enabled) this.applySuppressionClasses();
		this.bindEvents();
	}
	setEnabled(enabled) {
		this.enabled = enabled;
		if (enabled) this.applySuppressionClasses();
		else {
			this.recognizer.cancelActiveGesture();
			this.removeSuppressionClasses();
		}
	}
	applySuppressionClasses() {
		this.container.classList.add("custom-selectable", "tse-selectable");
	}
	removeSuppressionClasses() {
		this.container.classList.remove("custom-selectable", "tse-selectable", "tse-touch-selecting");
	}
	bindEvents() {
		const onPointerDown = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			if ((e.pointerType === "mouse" || e.pointerType === "pen") && e.target instanceof Element && e.target.closest("button, input, textarea, select, [role=\"button\"]") && this.container.contains(e.target)) return;
			this.recognizer.handlePointerDown(e);
		};
		const onPointerMove = (e) => {
			if (!this.enabled) return;
			this.recognizer.handlePointerMove(e);
		};
		const onPointerUp = (e) => {
			if (!this.enabled) return;
			this.recognizer.handlePointerUp(e);
		};
		const onPointerCancel = (e) => {
			if (!this.enabled) return;
			this.recognizer.handlePointerCancel(e);
		};
		const onWindowBlur = () => {
			if (!this.enabled) return;
			this.recognizer.handleWindowBlur();
		};
		const onLostPointerCapture = (e) => {
			if (!this.enabled) return;
			if (this.capturedPointerId === e.pointerId) {
				this.capturedPointerId = null;
				this.recognizer.handleWindowBlur();
			}
		};
		const onDoubleClick = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			if (e.target instanceof Element && e.target.closest("button, input, textarea, select, [role=\"button\"]")) return;
			this.recognizer.handleDoubleClick(e);
		};
		const onSelectStart = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			e.preventDefault();
		};
		const onContextMenu = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			if (this.suppressContextMenu === "never") return;
			if (this.suppressContextMenu === "always" || this.recognizer.wasLastPointerTouch || this.recognizer.isGestureActive) e.preventDefault();
		};
		const onClickCapture = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			if (this.recognizer.shouldSuppressClick() && isInteractiveTarget(e.target, this.container)) {
				e.preventDefault();
				e.stopPropagation();
			}
		};
		const onTouchMove = (e) => {
			if (!this.enabled) return;
			if (this.recognizer.isGestureActive && e.cancelable) e.preventDefault();
		};
		const onDragStart = (e) => {
			if (!this.enabled) return;
			if (isEditableTarget(e.target)) return;
			e.preventDefault();
		};
		this.container.addEventListener("pointerdown", onPointerDown);
		this.container.addEventListener("lostpointercapture", onLostPointerCapture);
		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("pointercancel", onPointerCancel);
		window.addEventListener("blur", onWindowBlur);
		this.container.addEventListener("touchmove", onTouchMove, { passive: false });
		this.container.addEventListener("dragstart", onDragStart);
		this.container.addEventListener("dblclick", onDoubleClick);
		this.container.addEventListener("selectstart", onSelectStart);
		this.container.addEventListener("contextmenu", onContextMenu);
		this.container.addEventListener("click", onClickCapture, true);
		this.cleanups.push(() => {
			this.container.removeEventListener("pointerdown", onPointerDown);
			this.container.removeEventListener("lostpointercapture", onLostPointerCapture);
			window.removeEventListener("pointermove", onPointerMove);
			window.removeEventListener("pointerup", onPointerUp);
			window.removeEventListener("pointercancel", onPointerCancel);
			window.removeEventListener("blur", onWindowBlur);
			this.container.removeEventListener("touchmove", onTouchMove);
			this.container.removeEventListener("dragstart", onDragStart);
			this.container.removeEventListener("dblclick", onDoubleClick);
			this.container.removeEventListener("selectstart", onSelectStart);
			this.container.removeEventListener("contextmenu", onContextMenu);
			this.container.removeEventListener("click", onClickCapture, true);
		});
	}
	destroy() {
		this.recognizer.destroy();
		this.removeSuppressionClasses();
		for (const cleanup of this.cleanups) cleanup();
		this.cleanups.length = 0;
	}
};
// src/selection/selection-handles.ts
var SelectionHandles = class {
	callbacks;
	container;
	mountTarget;
	layer;
	startHandle;
	endHandle;
	cleanups = [];
	activeKind = null;
	activePointerId = null;
	visible = false;
	destroyed = false;
	constructor(callbacks, passageId, container, mountTarget) {
		this.callbacks = callbacks;
		this.container = container;
		this.mountTarget = mountTarget;
		this.layer = markEngineIgnore(document.createElement("div"));
		this.layer.className = "tse-handles-layer";
		if (passageId) this.layer.setAttribute("data-tse-passage", passageId);
		this.layer.setAttribute("aria-hidden", "true");
		this.layer.style.display = "none";
		this.startHandle = this.createHandleButton("start", "Adjust selection start");
		this.endHandle = this.createHandleButton("end", "Adjust selection end");
		this.layer.append(this.startHandle, this.endHandle);
		this.syncMountParent();
		const onFullscreenChange = () => this.syncMountParent();
		document.addEventListener("fullscreenchange", onFullscreenChange);
		this.cleanups.push(() => {
			document.removeEventListener("fullscreenchange", onFullscreenChange);
		});
		this.bindHandleEvents(this.startHandle, "start");
		this.bindHandleEvents(this.endHandle, "end");
	}
	syncMountParent() {
		if (this.destroyed) return;
		const target = resolvePortalTarget(this.container, this.mountTarget);
		if (target && this.layer.parentNode !== target) target.appendChild(this.layer);
	}
	createHandleButton(kind, label) {
		const btn = markEngineIgnore(document.createElement("button"));
		btn.type = "button";
		btn.className = "tse-handle";
		btn.setAttribute("data-tse-handle", kind);
		btn.setAttribute("aria-label", label);
		const knob = markEngineIgnore(document.createElement("span"));
		knob.className = "tse-handle-knob";
		knob.setAttribute("aria-hidden", "true");
		btn.appendChild(knob);
		return btn;
	}
	bindHandleEvents(handle, kind) {
		const onPointerDown = (e) => {
			if (this.destroyed) return;
			if (e.pointerType === "mouse" && e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			this.activeKind = kind;
			this.activePointerId = e.pointerId;
			try {
				handle.setPointerCapture(e.pointerId);
			} catch {}
			this.callbacks.onHandleDragStart(kind);
		};
		const onPointerMove = (e) => {
			if (this.destroyed || this.activeKind !== kind || this.activePointerId !== e.pointerId) return;
			e.preventDefault();
			e.stopPropagation();
			const adjustedY = e.pointerType === "touch" ? e.clientY - 14 : e.clientY;
			this.callbacks.onHandleDragMove(kind, e.clientX, adjustedY);
		};
		const endDrag = (e) => {
			if (this.destroyed || this.activeKind !== kind || this.activePointerId !== e.pointerId) return;
			e.preventDefault();
			e.stopPropagation();
			try {
				if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
			} catch {}
			this.activeKind = null;
			this.activePointerId = null;
			this.callbacks.onHandleDragEnd(kind);
		};
		const onKeyDown = (e) => {
			if (!this.callbacks.onHandleNudge) return;
			if (e.key === "ArrowLeft") {
				e.preventDefault();
				this.callbacks.onHandleNudge(kind, -1);
			} else if (e.key === "ArrowRight") {
				e.preventDefault();
				this.callbacks.onHandleNudge(kind, 1);
			}
		};
		const onContextMenu = (e) => {
			e.preventDefault();
		};
		const onTouchStart = (e) => {
			if (this.destroyed) return;
			if (e.cancelable) e.preventDefault();
			e.stopPropagation();
		};
		const onTouchMove = (e) => {
			if (this.destroyed || this.activeKind !== kind) return;
			if (e.cancelable) e.preventDefault();
			e.stopPropagation();
		};
		handle.addEventListener("pointerdown", onPointerDown);
		handle.addEventListener("pointermove", onPointerMove);
		handle.addEventListener("pointerup", endDrag);
		handle.addEventListener("pointercancel", endDrag);
		handle.addEventListener("touchstart", onTouchStart, { passive: false });
		handle.addEventListener("touchmove", onTouchMove, { passive: false });
		handle.addEventListener("keydown", onKeyDown);
		handle.addEventListener("contextmenu", onContextMenu);
		this.cleanups.push(() => {
			handle.removeEventListener("pointerdown", onPointerDown);
			handle.removeEventListener("pointermove", onPointerMove);
			handle.removeEventListener("pointerup", endDrag);
			handle.removeEventListener("pointercancel", endDrag);
			handle.removeEventListener("touchstart", onTouchStart);
			handle.removeEventListener("touchmove", onTouchMove);
			handle.removeEventListener("keydown", onKeyDown);
			handle.removeEventListener("contextmenu", onContextMenu);
		});
	}
	get isDragging() {
		return this.activeKind !== null;
	}
	containsTarget(target) {
		return target instanceof Node && this.layer.contains(target);
	}
	update(anchors, clipRect) {
		if (this.destroyed || !anchors) {
			this.hide();
			return;
		}
		this.visible = true;
		this.layer.style.display = "block";
		this.layer.setAttribute("aria-hidden", "false");
		this.positionHandle(this.startHandle, anchors.startPoint.x, anchors.startPoint.y, clipRect);
		this.positionHandle(this.endHandle, anchors.endPoint.x, anchors.endPoint.y, clipRect);
	}
	positionHandle(handle, x, y, clipRect) {
		if (clipRect) {
			if (y < clipRect.top - 8 || y > clipRect.bottom + 8 || x < clipRect.left - 8 || x > clipRect.right + 8) {
				handle.style.visibility = "hidden";
				return;
			}
		}
		handle.style.visibility = "visible";
		const left = Math.round(x - 22);
		const top = Math.round(y - 2);
		handle.style.transform = `translate3d(${left}px, ${top}px, 0)`;
	}
	hide() {
		if (!this.visible && this.layer.style.display === "none") return;
		this.visible = false;
		this.layer.style.display = "none";
		this.layer.setAttribute("aria-hidden", "true");
	}
	destroy() {
		if (this.destroyed) return;
		this.destroyed = true;
		for (const cleanup of this.cleanups) cleanup();
		this.cleanups.length = 0;
		this.layer.remove();
	}
};
// src/core/state.ts
function createEngineState(passageId) {
	return {
		passageId,
		selection: null,
		isSelecting: false,
		isDraggingHandle: false,
		activeAnnotationId: null,
		annotations: /* @__PURE__ */ new Map()
	};
}
function selectionsEqual(a, b) {
	if (a === b) return true;
	if (!a || !b) return false;
	return a.passageId === b.passageId && a.startOffset === b.startOffset && a.endOffset === b.endOffset && a.direction === b.direction && a.selectedText === b.selectedText;
}
// src/text/position-mapper.ts
function pointInRect(x, y, rect, pad = 0) {
	return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad;
}
function getCharacterRect(textMap, charOffset) {
	if (charOffset < 0 || charOffset >= textMap.charLength) return null;
	const range = createRangeFromOffsets(textMap, charOffset, charOffset + 1);
	if (!range || typeof range.getBoundingClientRect !== "function") return null;
	const rect = range.getBoundingClientRect();
	if (rect.width === 0 && rect.height === 0) return null;
	return rect;
}
function findNearestOffsetByGeometry(textMap, clientX, clientY) {
	const textRuns = [];
	for (const run of textMap.runs) if (run.node !== null && run.charEnd > run.charStart) textRuns.push(run);
	if (textRuns.length === 0) return null;
	const candidates = [];
	for (const run of textRuns) {
		const range = createRangeFromOffsets(textMap, run.charStart, run.charEnd);
		if (!range || typeof range.getClientRects !== "function") continue;
		const rects = range.getClientRects();
		for (let i = 0; i < rects.length; i += 1) {
			const rect = rects[i];
			if (rect.width <= 0 && rect.height <= 0) continue;
			const verticalDist = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
			const horizontalDist = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
			candidates.push({
				run,
				rect,
				verticalDist,
				horizontalDist
			});
		}
	}
	if (candidates.length === 0) return null;
	candidates.sort((a, b) => {
		if (a.verticalDist !== b.verticalDist) return a.verticalDist - b.verticalDist;
		return a.horizontalDist - b.horizontalDist;
	});
	const best = candidates[0];
	const run = best.run;
	if (run.charEnd - run.charStart <= 1) return clientX >= best.rect.left + best.rect.width / 2 ? run.charEnd : run.charStart;
	let bestOffset = run.charStart;
	let bestScore = 1e400;
	for (let offset = run.charStart; offset < run.charEnd; offset += 1) {
		const rect = getCharacterRect(textMap, offset);
		if (!rect) continue;
		const vDist = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
		const midX = rect.left + rect.width / 2;
		const hDist = Math.abs(clientX - midX);
		const score = vDist * 1e3 + hDist;
		if (score < bestScore) {
			bestScore = score;
			bestOffset = clientX > midX ? offset + 1 : offset;
		}
	}
	return clamp(bestOffset, 0, textMap.charLength);
}
function verifyWordHitOffset(textMap, offset, clientX, clientY, slop) {
	const rightRect = getCharacterRect(textMap, offset);
	const leftRect = getCharacterRect(textMap, offset - 1);
	if (leftRect && pointInRect(clientX, clientY, leftRect, 2)) return offset - 1;
	if (rightRect && pointInRect(clientX, clientY, rightRect, 2)) return offset;
	if (leftRect && pointInRect(clientX, clientY, leftRect, slop)) return offset - 1;
	if (rightRect && pointInRect(clientX, clientY, rightRect, slop)) return offset;
	return null;
}
/**
* Resolves viewport coordinates `(clientX, clientY)` to a normalized `TextMap` character offset.
*/
function resolvePointToOffset(textMap, container, clientX, clientY, options = {}) {
	if (typeof document === "undefined" || textMap.charLength === 0) return null;
	const doc = document;
	const containerRect = container.getBoundingClientRect();
	if (options.forWordHitTest) {
		if (!pointInRect(clientX, clientY, containerRect, options.hitSlop ?? 12)) return null;
	}
	const probeX = options.forWordHitTest ? clientX : clamp(clientX, containerRect.left + 1, Math.max(containerRect.left + 1, containerRect.right - 1));
	const probeY = options.forWordHitTest ? clientY : clamp(clientY, containerRect.top + 1, Math.max(containerRect.top + 1, containerRect.bottom - 1));
	let caretNode = null;
	let caretOffset = null;
	if (typeof doc.caretPositionFromPoint === "function") {
		const pos = doc.caretPositionFromPoint(probeX, probeY);
		if (pos && container.contains(pos.offsetNode)) {
			caretNode = pos.offsetNode;
			caretOffset = textMap.domPointToCharOffset(pos.offsetNode, pos.offset);
		}
	} else if (typeof doc.caretRangeFromPoint === "function") {
		const range = doc.caretRangeFromPoint(probeX, probeY);
		if (range && container.contains(range.startContainer)) {
			caretNode = range.startContainer;
			caretOffset = textMap.domPointToCharOffset(range.startContainer, range.startOffset);
		}
	}
	if (caretOffset !== null && caretNode !== null && caretNode.nodeType !== Node.TEXT_NODE) {
		const slop = options.hitSlop ?? 12;
		const rightRect = getCharacterRect(textMap, caretOffset);
		const leftRect = getCharacterRect(textMap, caretOffset - 1);
		if (!(leftRect !== null && pointInRect(probeX, probeY, leftRect, slop) || rightRect !== null && pointInRect(probeX, probeY, rightRect, slop))) caretOffset = null;
	}
	if (caretOffset !== null) {
		if (options.forWordHitTest) return verifyWordHitOffset(textMap, caretOffset, clientX, clientY, options.hitSlop ?? 12);
		return clamp(caretOffset, 0, textMap.charLength);
	}
	if (options.forWordHitTest) {
		const candidate = findNearestOffsetByGeometry(textMap, clientX, clientY);
		if (candidate === null) return null;
		return verifyWordHitOffset(textMap, candidate, clientX, clientY, options.hitSlop ?? 12);
	}
	return findNearestOffsetByGeometry(textMap, probeX, probeY);
}
// src/text/word-boundary.ts
const wordSegmenterCache = /* @__PURE__ */ new Map();
const wordSegmentsCache = /* @__PURE__ */ new WeakMap();
function getWordSegmenter(locale) {
	if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
	const key = locale ?? "__default__";
	let segmenter = wordSegmenterCache.get(key);
	if (!segmenter) {
		segmenter = new Intl.Segmenter(locale, { granularity: "word" });
		wordSegmenterCache.set(key, segmenter);
	}
	return segmenter;
}
const UNICODE_WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
function segmentWordsFallback(text) {
	const segments = [];
	let lastIndex = 0;
	UNICODE_WORD_RE.lastIndex = 0;
	let match = UNICODE_WORD_RE.exec(text);
	while (match !== null) {
		if (match.index > lastIndex) segments.push({
			utf16Start: lastIndex,
			utf16End: match.index,
			isWordLike: false
		});
		segments.push({
			utf16Start: match.index,
			utf16End: match.index + match[0].length,
			isWordLike: true
		});
		lastIndex = match.index + match[0].length;
		match = UNICODE_WORD_RE.exec(text);
	}
	if (lastIndex < text.length) segments.push({
		utf16Start: lastIndex,
		utf16End: text.length,
		isWordLike: false
	});
	return segments;
}
function getWordSegments(textMap) {
	let cached = wordSegmentsCache.get(textMap);
	if (cached) return cached;
	const text = textMap.normalizedText;
	const segmenter = getWordSegmenter(textMap.locale);
	if (segmenter) {
		cached = [];
		for (const seg of segmenter.segment(text)) cached.push({
			utf16Start: seg.index,
			utf16End: seg.index + seg.segment.length,
			isWordLike: Boolean(seg.isWordLike)
		});
	} else cached = segmentWordsFallback(text);
	wordSegmentsCache.set(textMap, cached);
	return cached;
}
function findSegmentIndex(segments, utf16Offset) {
	let lo = 0;
	let hi = segments.length - 1;
	while (lo <= hi) {
		const mid = lo + hi >>> 1;
		const seg = segments[mid];
		if (utf16Offset < seg.utf16Start) hi = mid - 1;
		else if (utf16Offset >= seg.utf16End) lo = mid + 1;
		else return mid;
	}
	return -1;
}
function getWordBoundaryAtOffset(textMap, charOffset, options = {}) {
	if (textMap.charLength === 0) return null;
	const clampedChar = Math.max(0, Math.min(charOffset, textMap.charLength));
	const segments = getWordSegments(textMap);
	if (segments.length === 0) return null;
	const utf16Offset = textMap.charOffsetToNormUtf16(clampedChar === textMap.charLength ? textMap.charLength - 1 : clampedChar);
	const idx = findSegmentIndex(segments, utf16Offset);
	if (idx === -1) return null;
	let target = segments[idx];
	if (!target.isWordLike) {
		if (!options.snapToAdjacentWord) return null;
		const segText = textMap.normalizedText.slice(target.utf16Start, target.utf16End);
		const prev = idx > 0 ? segments[idx - 1] : void 0;
		const next = idx + 1 < segments.length ? segments[idx + 1] : void 0;
		const prevWord = prev?.isWordLike ? prev : void 0;
		const nextWord = next?.isWordLike ? next : void 0;
		if (prevWord && nextWord) {
			const distPrev = utf16Offset - target.utf16Start;
			target = target.utf16End - 1 - utf16Offset < distPrev ? nextWord : prevWord;
		} else if (prevWord && (!/^\s+$/.test(segText) || !segText.includes("\n"))) target = prevWord;
		else if (nextWord && (!/^\s+$/.test(segText) || !segText.includes("\n"))) target = nextWord;
		else return null;
	}
	const startOffset = textMap.normUtf16ToCharOffset(target.utf16Start);
	const endOffset = textMap.normUtf16ToCharOffset(target.utf16End);
	if (endOffset <= startOffset) return null;
	return {
		startOffset,
		endOffset,
		text: textMap.slice(startOffset, endOffset)
	};
}
function getParagraphBoundaryAtOffset(textMap, charOffset) {
	if (textMap.charLength === 0) return null;
	const clamped = Math.max(0, Math.min(charOffset, textMap.charLength - 1));
	const utf16 = textMap.charOffsetToNormUtf16(clamped);
	const text = textMap.normalizedText;
	let paraStartUtf16 = text.lastIndexOf("\n", utf16);
	paraStartUtf16 = paraStartUtf16 === -1 ? 0 : paraStartUtf16 + 1;
	let paraEndUtf16 = text.indexOf("\n", utf16);
	if (paraEndUtf16 === -1) paraEndUtf16 = text.length;
	const startOffset = textMap.normUtf16ToCharOffset(paraStartUtf16);
	const endOffset = textMap.normUtf16ToCharOffset(paraEndUtf16);
	if (endOffset <= startOffset) return null;
	return {
		startOffset,
		endOffset,
		text: textMap.slice(startOffset, endOffset)
	};
}
// src/selection/selection-manager.ts
var SelectionManager = class {
	state;
	events;
	getTextMap;
	selectWordsOnLongPress;
	dragAnchorOffset = null;
	anchorSelectionRange = null;
	handleFixedOffset = null;
	rafPending = false;
	pendingMovePoint = null;
	onVisualSync;
	constructor(options) {
		this.state = options.state;
		this.events = options.events;
		this.getTextMap = options.getTextMap;
		this.selectWordsOnLongPress = options.selectWordsOnLongPress;
	}
	setVisualSyncCallback(cb) {
		this.onVisualSync = cb;
	}
	getSelection() {
		return this.state.selection ? { ...this.state.selection } : null;
	}
	getSelectionRange() {
		const sel = this.state.selection;
		if (!sel) return null;
		return createRangeFromOffsets(this.getTextMap(), sel.startOffset, sel.endOffset);
	}
	setSelectionOffsets(startOffset, endOffset, direction = "forward", emitComplete = false) {
		const textMap = this.getTextMap();
		const a = clamp(startOffset, 0, textMap.charLength);
		const b = clamp(endOffset, 0, textMap.charLength);
		const start = Math.min(a, b);
		const end = Math.max(a, b);
		if (end <= start) {
			this.clearSelection();
			return null;
		}
		const next = {
			passageId: this.state.passageId,
			startOffset: start,
			endOffset: end,
			selectedText: textMap.slice(start, end),
			direction
		};
		const changed = !selectionsEqual(this.state.selection, next);
		this.state.selection = next;
		this.state.activeAnnotationId = null;
		if (changed) this.events.emit("selectionchange", { ...next });
		this.onVisualSync?.();
		if (emitComplete) this.events.emit("selectioncomplete", { ...next });
		return { ...next };
	}
	selectWordAtPoint(clientX, clientY, snapToAdjacentWord = true) {
		const textMap = this.getTextMap();
		const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, { forWordHitTest: true });
		if (offset === null) return null;
		if (!this.selectWordsOnLongPress && !snapToAdjacentWord) return this.setSelectionOffsets(offset, Math.min(textMap.charLength, offset + 1), "forward", true);
		const boundary = getWordBoundaryAtOffset(textMap, offset, { snapToAdjacentWord });
		if (!boundary) return null;
		this.events.emit("selectionstart", null);
		return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, "forward", true);
	}
	selectWordAtPointAlways(clientX, clientY) {
		const textMap = this.getTextMap();
		const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, { forWordHitTest: true });
		if (offset === null) return null;
		const boundary = getWordBoundaryAtOffset(textMap, offset, { snapToAdjacentWord: true });
		if (!boundary) return null;
		this.events.emit("selectionstart", null);
		return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, "forward", true);
	}
	selectParagraphAtPoint(clientX, clientY) {
		const textMap = this.getTextMap();
		const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY, { forWordHitTest: true });
		if (offset === null) return null;
		const boundary = getParagraphBoundaryAtOffset(textMap, offset);
		if (!boundary) return null;
		this.events.emit("selectionstart", null);
		return this.setSelectionOffsets(boundary.startOffset, boundary.endOffset, "forward", true);
	}
	startDragAtPoint(clientX, clientY) {
		const textMap = this.getTextMap();
		const offset = resolvePointToOffset(textMap, textMap.container, clientX, clientY);
		if (offset === null) return;
		this.anchorSelectionRange = null;
		this.dragAnchorOffset = offset;
		this.state.isSelecting = true;
		this.state.activeAnnotationId = null;
		this.events.emit("selectionstart", this.getSelection());
	}
	startDragFromSelection(clientX, clientY) {
		const sel = this.state.selection;
		if (!sel) {
			this.startDragAtPoint(clientX, clientY);
			return;
		}
		this.anchorSelectionRange = {
			start: sel.startOffset,
			end: sel.endOffset
		};
		this.dragAnchorOffset = sel.startOffset;
		this.state.isSelecting = true;
		this.state.activeAnnotationId = null;
		this.events.emit("selectionstart", { ...sel });
	}
	extendDragToPoint(clientX, clientY) {
		if (this.dragAnchorOffset === null) return;
		this.pendingMovePoint = {
			x: clientX,
			y: clientY
		};
		if (this.rafPending) return;
		this.rafPending = true;
		const run = () => {
			this.rafPending = false;
			const pt = this.pendingMovePoint;
			this.pendingMovePoint = null;
			if (!pt || this.dragAnchorOffset === null) return;
			const textMap = this.getTextMap();
			const focusOffset = resolvePointToOffset(textMap, textMap.container, pt.x, pt.y);
			if (focusOffset === null) return;
			const anchorRange = this.anchorSelectionRange;
			if (anchorRange) {
				if (focusOffset >= anchorRange.end) this.setSelectionOffsets(anchorRange.start, focusOffset, "forward", false);
				else if (focusOffset <= anchorRange.start) this.setSelectionOffsets(focusOffset, anchorRange.end, "backward", false);
				else this.setSelectionOffsets(anchorRange.start, anchorRange.end, "forward", false);
				return;
			}
			const anchor = this.dragAnchorOffset;
			if (focusOffset === anchor) {
				if (this.state.selection !== null) {
					this.state.selection = null;
					this.events.emit("selectionchange", null);
					this.onVisualSync?.();
				}
				return;
			}
			const direction = focusOffset >= anchor ? "forward" : "backward";
			this.setSelectionOffsets(anchor, focusOffset, direction, false);
		};
		if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
		else run();
	}
	finishDrag(clientX, clientY) {
		if (this.dragAnchorOffset === null) return;
		const textMap = this.getTextMap();
		const focusOffset = resolvePointToOffset(textMap, textMap.container, clientX, clientY);
		const anchor = this.dragAnchorOffset;
		const anchorRange = this.anchorSelectionRange;
		this.dragAnchorOffset = null;
		this.anchorSelectionRange = null;
		this.pendingMovePoint = null;
		this.state.isSelecting = false;
		if (anchorRange && focusOffset !== null) {
			if (focusOffset >= anchorRange.end) this.setSelectionOffsets(anchorRange.start, focusOffset, "forward", true);
			else if (focusOffset <= anchorRange.start) this.setSelectionOffsets(focusOffset, anchorRange.end, "backward", true);
			else this.setSelectionOffsets(anchorRange.start, anchorRange.end, "forward", true);
			return;
		}
		if (focusOffset !== null && focusOffset !== anchor) {
			const direction = focusOffset >= anchor ? "forward" : "backward";
			this.setSelectionOffsets(anchor, focusOffset, direction, true);
		} else if (this.state.selection) {
			this.events.emit("selectioncomplete", { ...this.state.selection });
			this.onVisualSync?.();
		} else this.clearSelection();
	}
	startHandleDrag(kind) {
		const sel = this.state.selection;
		if (!sel) return;
		this.state.isDraggingHandle = true;
		this.state.isSelecting = true;
		this.handleFixedOffset = kind === "start" ? sel.endOffset : sel.startOffset;
		this.events.emit("selectionstart", { ...sel });
	}
	moveHandleDrag(kind, clientX, clientY) {
		if (this.handleFixedOffset === null) return;
		this.pendingMovePoint = {
			x: clientX,
			y: clientY
		};
		if (this.rafPending) return;
		this.rafPending = true;
		const run = () => {
			this.rafPending = false;
			const pt = this.pendingMovePoint;
			this.pendingMovePoint = null;
			if (!pt || this.handleFixedOffset === null) return;
			const textMap = this.getTextMap();
			const newOffset = resolvePointToOffset(textMap, textMap.container, pt.x, pt.y);
			if (newOffset === null) return;
			const fixed = this.handleFixedOffset;
			if (newOffset === fixed) {
				const fallbackEnd = kind === "start" ? Math.max(0, fixed - 1) : Math.min(textMap.charLength, fixed + 1);
				if (fallbackEnd !== fixed) this.setSelectionOffsets(fixed, fallbackEnd, fallbackEnd > fixed ? "forward" : "backward", false);
				return;
			}
			const direction = newOffset >= fixed ? "forward" : "backward";
			this.setSelectionOffsets(fixed, newOffset, direction, false);
		};
		if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
		else run();
	}
	endHandleDrag() {
		this.handleFixedOffset = null;
		this.pendingMovePoint = null;
		this.state.isDraggingHandle = false;
		this.state.isSelecting = false;
		if (this.state.selection) {
			this.events.emit("selectioncomplete", { ...this.state.selection });
			this.onVisualSync?.();
		}
	}
	nudgeHandle(kind, delta) {
		const sel = this.state.selection;
		if (!sel) return;
		const textMap = this.getTextMap();
		if (kind === "start") {
			const nextStart = clamp(sel.startOffset + delta, 0, sel.endOffset - 1);
			this.setSelectionOffsets(nextStart, sel.endOffset, "backward", true);
		} else {
			const nextEnd = clamp(sel.endOffset + delta, sel.startOffset + 1, textMap.charLength);
			this.setSelectionOffsets(sel.startOffset, nextEnd, "forward", true);
		}
	}
	cancelSelection() {
		const hadSelection = this.state.selection !== null || this.state.isSelecting;
		this.dragAnchorOffset = null;
		this.anchorSelectionRange = null;
		this.handleFixedOffset = null;
		this.pendingMovePoint = null;
		this.state.isSelecting = false;
		this.state.isDraggingHandle = false;
		this.state.selection = null;
		this.state.activeAnnotationId = null;
		if (hadSelection) this.events.emit("selectioncancel");
		this.onVisualSync?.();
	}
	clearSelection() {
		const hadSelection = this.state.selection !== null || this.state.activeAnnotationId !== null;
		this.dragAnchorOffset = null;
		this.anchorSelectionRange = null;
		this.handleFixedOffset = null;
		this.pendingMovePoint = null;
		this.state.isSelecting = false;
		this.state.isDraggingHandle = false;
		this.state.selection = null;
		this.state.activeAnnotationId = null;
		if (hadSelection) this.events.emit("selectionclear");
		this.onVisualSync?.();
	}
};
// src/utils/unicode.ts
const ASCII_PRINTABLE_AND_LF_TAB_RE = /^[\x20-\x7E\n\t]*$/;
const graphemeSegmenterCache = /* @__PURE__ */ new Map();
function getGraphemeSegmenter(locale) {
	if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
	const key = locale ?? "__default__";
	let segmenter = graphemeSegmenterCache.get(key);
	if (!segmenter) {
		segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
		graphemeSegmenterCache.set(key, segmenter);
	}
	return segmenter;
}
/**
* Splits a string into user-visible grapheme clusters with exact UTF-16 code unit spans.
* Falls back to Unicode code-point iteration when Intl.Segmenter is unavailable so surrogate
* pairs are never split.
*/
function segmentGraphemes(text, locale) {
	if (text.length === 0) return [];
	if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) {
		const out = new Array(text.length);
		for (let i = 0; i < text.length; i += 1) out[i] = {
			text: text[i],
			utf16Start: i,
			utf16End: i + 1
		};
		return out;
	}
	const segmenter = getGraphemeSegmenter(locale);
	if (segmenter) {
		const out = [];
		for (const seg of segmenter.segment(text)) out.push({
			text: seg.segment,
			utf16Start: seg.index,
			utf16End: seg.index + seg.segment.length
		});
		return out;
	}
	const out = [];
	let utf16Index = 0;
	for (const cp of text) {
		const len = cp.length;
		out.push({
			text: cp,
			utf16Start: utf16Index,
			utf16End: utf16Index + len
		});
		utf16Index += len;
	}
	return out;
}
function isAsciiSingleUnitText(text) {
	return ASCII_PRINTABLE_AND_LF_TAB_RE.test(text);
}
function sliceByGrapheme(text, start, end, locale) {
	if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) return text.slice(start, end);
	const clusters = segmentGraphemes(text, locale);
	const s = Math.max(0, start);
	const e = end === void 0 ? clusters.length : Math.min(clusters.length, Math.max(s, end));
	if (s >= e) return "";
	const utf16Start = clusters[s].utf16Start;
	const utf16End = clusters[e - 1].utf16End;
	return text.slice(utf16Start, utf16End);
}
function countGraphemes(text, locale) {
	if (ASCII_PRINTABLE_AND_LF_TAB_RE.test(text)) return text.length;
	return segmentGraphemes(text, locale).length;
}
// src/text/text-node-index.ts
function isPreformatted(el) {
	if (!el) return false;
	if (el.tagName === "PRE") return true;
	if (typeof getComputedStyle === "function") {
		const ws = getComputedStyle(el).whiteSpace;
		return ws === "pre" || ws === "pre-wrap" || ws === "break-spaces";
	}
	return false;
}
/**
* Traverses the container with TreeWalker in document order without mutating the DOM,
* producing text-node, <br>, and block-boundary tokens.
*/
function collectTextTokens(container) {
	if (typeof document === "undefined") return [];
	const tokens = [];
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(node) {
		if (node.nodeType === Node.ELEMENT_NODE) {
			if (isSkippedElement(node)) return NodeFilter.FILTER_REJECT;
			return NodeFilter.FILTER_ACCEPT;
		}
		if (node.nodeType === Node.TEXT_NODE) return node.data.length > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
		return NodeFilter.FILTER_SKIP;
	} });
	const blockStack = [];
	let current = walker.nextNode();
	while (current) {
		while (blockStack.length > 0) {
			const top = blockStack[blockStack.length - 1];
			if (top.contains(current)) break;
			blockStack.pop();
			tokens.push({
				kind: "block-break",
				element: top
			});
		}
		if (current.nodeType === Node.ELEMENT_NODE) {
			const el = current;
			if (el.tagName === "BR") tokens.push({
				kind: "br",
				element: el
			});
			else if (isBlockElement(el)) {
				tokens.push({
					kind: "block-break",
					element: el
				});
				blockStack.push(el);
			}
		} else if (current.nodeType === Node.TEXT_NODE) {
			const textNode = current;
			tokens.push({
				kind: "text",
				node: textNode,
				preformatted: isPreformatted(textNode.parentElement)
			});
		}
		current = walker.nextNode();
	}
	while (blockStack.length > 0) {
		const top = blockStack.pop();
		tokens.push({
			kind: "block-break",
			element: top
		});
	}
	return tokens;
}
// src/text/text-map.ts
const HTML_WS_RE = /^[ \t\n\r\f]+$/;
var TextMap = class {
	container;
	locale;
	normalizedText;
	charLength;
	runs;
	textNodes;
	nodeRunsMap;
	normUtf16ByChar;
	isAsciiNormalized;
	constructor(container, normalizedText, charLength, runs, textNodes, nodeRunsMap, locale) {
		this.container = container;
		this.locale = locale;
		this.normalizedText = normalizedText;
		this.charLength = charLength;
		this.runs = runs;
		this.textNodes = textNodes;
		this.nodeRunsMap = nodeRunsMap;
		this.isAsciiNormalized = isAsciiSingleUnitText(normalizedText);
		if (this.isAsciiNormalized) this.normUtf16ByChar = null;
		else {
			const table = new Array(charLength + 1);
			let idx = 0;
			for (const run of runs) {
				const count = run.charEnd - run.charStart;
				if (run.graphemeNormUtf16Offsets) for (let i = 0; i < count; i += 1) {
					table[idx] = run.graphemeNormUtf16Offsets[i];
					idx += 1;
				}
				else for (let i = 0; i < count; i += 1) {
					table[idx] = run.utf16NormStart + i;
					idx += 1;
				}
			}
			table[charLength] = normalizedText.length;
			this.normUtf16ByChar = table;
		}
	}
	charOffsetToNormUtf16(charOffset) {
		const clamped = Math.max(0, Math.min(charOffset, this.charLength));
		if (!this.normUtf16ByChar) return clamped;
		return this.normUtf16ByChar[clamped] ?? this.normalizedText.length;
	}
	normUtf16ToCharOffset(utf16Offset) {
		const clamped = Math.max(0, Math.min(utf16Offset, this.normalizedText.length));
		if (!this.normUtf16ByChar) return clamped;
		const table = this.normUtf16ByChar;
		let lo = 0;
		let hi = this.charLength;
		while (lo < hi) {
			const mid = lo + hi + 1 >>> 1;
			if (table[mid] <= clamped) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	}
	slice(startOffset, endOffset) {
		const start = Math.max(0, Math.min(startOffset, this.charLength));
		const end = Math.max(start, Math.min(endOffset, this.charLength));
		if (start === end) return "";
		return this.normalizedText.slice(this.charOffsetToNormUtf16(start), this.charOffsetToNormUtf16(end));
	}
	charOffsetToDomPoint(charOffset, bias = "start") {
		const clamped = Math.max(0, Math.min(charOffset, this.charLength));
		if (this.runs.length === 0) return {
			node: this.container,
			offset: 0
		};
		if (bias === "start") {
			const runIdx = this.findRunIndexAtOrAfter(clamped);
			for (let i = runIdx; i < this.runs.length; i += 1) {
				const run = this.runs[i];
				if (run.node !== null) {
					const offset = Math.max(run.charStart, Math.min(clamped, run.charEnd));
					return {
						node: run.node,
						offset: this.getNodeUtf16OffsetInRun(run, offset - run.charStart)
					};
				}
			}
			for (let i = Math.min(runIdx, this.runs.length - 1); i >= 0; i -= 1) {
				const run = this.runs[i];
				if (run.node !== null) return {
					node: run.node,
					offset: run.nodeUtf16End
				};
			}
		} else {
			const runIdx = this.findRunIndexForEnd(clamped);
			for (let i = runIdx; i >= 0; i -= 1) {
				const run = this.runs[i];
				if (run.node !== null) {
					const offset = Math.max(run.charStart, Math.min(clamped, run.charEnd));
					return {
						node: run.node,
						offset: this.getNodeUtf16OffsetInRun(run, offset - run.charStart)
					};
				}
			}
			for (let i = Math.max(0, runIdx); i < this.runs.length; i += 1) {
				const run = this.runs[i];
				if (run.node !== null) return {
					node: run.node,
					offset: run.nodeUtf16Start
				};
			}
		}
		return {
			node: this.container,
			offset: 0
		};
	}
	domPointToCharOffset(node, utf16Offset) {
		if (node.nodeType === Node.TEXT_NODE) {
			const runs = this.nodeRunsMap.get(node);
			if (!runs || runs.length === 0) return this.findNearestCharOffsetForUnindexedNode(node);
			if (utf16Offset <= runs[0].nodeUtf16Start) return runs[0].charStart;
			const last = runs[runs.length - 1];
			if (utf16Offset >= last.nodeUtf16End) return last.charEnd;
			for (let i = 0; i < runs.length; i += 1) {
				const run = runs[i];
				if (utf16Offset >= run.nodeUtf16Start && utf16Offset <= run.nodeUtf16End) {
					if (!run.graphemeNodeUtf16Offsets) return run.charStart + (utf16Offset - run.nodeUtf16Start);
					const offsets = run.graphemeNodeUtf16Offsets;
					let bestIdx = 0;
					let bestDist = 1e400;
					for (let j = 0; j < offsets.length; j += 1) {
						const dist = Math.abs(offsets[j] - utf16Offset);
						if (dist < bestDist) {
							bestDist = dist;
							bestIdx = j;
						} else if (offsets[j] > utf16Offset) break;
					}
					return run.charStart + bestIdx;
				}
				const next = runs[i + 1];
				if (next && utf16Offset > run.nodeUtf16End && utf16Offset < next.nodeUtf16Start) return run.charEnd;
			}
			return last.charEnd;
		}
		if (node.nodeType === Node.ELEMENT_NODE) return this.elementPointToCharOffset(node, utf16Offset);
		return null;
	}
	getNodeUtf16OffsetInRun(run, localCharIdx) {
		const count = run.charEnd - run.charStart;
		const clamped = Math.max(0, Math.min(localCharIdx, count));
		if (!run.graphemeNodeUtf16Offsets) return run.nodeUtf16Start + clamped;
		return run.graphemeNodeUtf16Offsets[clamped] ?? run.nodeUtf16End;
	}
	findRunIndexAtOrAfter(charOffset) {
		let lo = 0;
		let hi = this.runs.length - 1;
		while (lo < hi) {
			const mid = lo + hi >>> 1;
			if (this.runs[mid].charEnd <= charOffset) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}
	findRunIndexForEnd(charOffset) {
		if (charOffset <= 0) return 0;
		let lo = 0;
		let hi = this.runs.length - 1;
		while (lo < hi) {
			const mid = lo + hi >>> 1;
			if (this.runs[mid].charEnd < charOffset) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}
	elementPointToCharOffset(element, childIndex) {
		if (this.runs.length === 0) return 0;
		const child = element.childNodes[childIndex] ?? null;
		const referenceNode = child ?? element;
		const afterEnd = child === null;
		for (const run of this.runs) {
			if (!run.node) continue;
			const pos = referenceNode.compareDocumentPosition(run.node);
			if (pos === 0 || (pos & Node.DOCUMENT_POSITION_CONTAINED_BY) !== 0) return afterEnd ? run.charEnd : run.charStart;
			if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) return afterEnd ? run.charStart : run.charStart;
		}
		return this.charLength;
	}
	findNearestCharOffsetForUnindexedNode(node) {
		for (const run of this.runs) {
			if (!run.node) continue;
			if ((node.compareDocumentPosition(run.node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) return run.charStart;
		}
		return this.charLength;
	}
};
function buildTextMap(container, locale) {
	const tokens = collectTextTokens(container);
	const runs = [];
	const textNodes = [];
	const nodeRunsMap = /* @__PURE__ */ new Map();
	const textChunks = [];
	let charCursor = 0;
	let normUtf16Cursor = 0;
	let hasContent = false;
	let pendingBlockBreak = false;
	let pendingSpace = null;
	let lastEmittedWasBreak = false;
	let lastEmittedWasSpace = false;
	const pushRun = (run, chunk) => {
		runs.push(run);
		textChunks.push(chunk);
		charCursor = run.charEnd;
		normUtf16Cursor = run.utf16NormEnd;
		if (run.node) {
			let arr = nodeRunsMap.get(run.node);
			if (!arr) {
				arr = [];
				nodeRunsMap.set(run.node, arr);
			}
			arr.push(run);
		}
	};
	const flushPendingBreak = (anchorElement) => {
		if (!pendingBlockBreak || !hasContent || lastEmittedWasBreak) {
			pendingBlockBreak = false;
			return;
		}
		pendingBlockBreak = false;
		pendingSpace = null;
		const run = {
			charStart: charCursor,
			charEnd: charCursor + 1,
			utf16NormStart: normUtf16Cursor,
			utf16NormEnd: normUtf16Cursor + 1,
			node: null,
			nodeUtf16Start: 0,
			nodeUtf16End: 0,
			graphemeNodeUtf16Offsets: null,
			graphemeNormUtf16Offsets: null,
			anchorElement
		};
		pushRun(run, "\n");
		lastEmittedWasBreak = true;
		lastEmittedWasSpace = false;
	};
	const flushPendingSpace = () => {
		if (!pendingSpace) return;
		const ps = pendingSpace;
		pendingSpace = null;
		if (!hasContent || lastEmittedWasBreak || lastEmittedWasSpace) return;
		const run = {
			charStart: charCursor,
			charEnd: charCursor + 1,
			utf16NormStart: normUtf16Cursor,
			utf16NormEnd: normUtf16Cursor + 1,
			node: ps.node,
			nodeUtf16Start: ps.nodeUtf16Start,
			nodeUtf16End: ps.nodeUtf16End,
			graphemeNodeUtf16Offsets: ps.nodeUtf16End - ps.nodeUtf16Start === 1 ? null : [ps.nodeUtf16Start, ps.nodeUtf16End],
			graphemeNormUtf16Offsets: null
		};
		pushRun(run, " ");
		lastEmittedWasSpace = true;
		lastEmittedWasBreak = false;
	};
	for (const token of tokens) {
		if (token.kind === "block-break") {
			pendingSpace = null;
			if (hasContent && !lastEmittedWasBreak) pendingBlockBreak = true;
			continue;
		}
		if (token.kind === "br") {
			pendingSpace = null;
			if (hasContent) {
				pendingBlockBreak = false;
				pushRun({
					charStart: charCursor,
					charEnd: charCursor + 1,
					utf16NormStart: normUtf16Cursor,
					utf16NormEnd: normUtf16Cursor + 1,
					node: null,
					nodeUtf16Start: 0,
					nodeUtf16End: 0,
					graphemeNodeUtf16Offsets: null,
					graphemeNormUtf16Offsets: null,
					anchorElement: token.element
				}, "\n");
				lastEmittedWasBreak = true;
				lastEmittedWasSpace = false;
			}
			continue;
		}
		const { node, preformatted } = token;
		const raw = node.data;
		if (raw.length === 0) continue;
		textNodes.push(node);
		if (preformatted) {
			flushPendingBreak();
			flushPendingSpace();
			const normalizedPre = raw.replace(/\r\n?/g, "\n");
			const clusters = segmentGraphemes(normalizedPre, locale);
			if (clusters.length === 0) continue;
			const ascii = isAsciiSingleUnitText(raw) && !raw.includes("\r");
			const graphemeNormUtf16Offsets = ascii ? null : [...clusters.map((c) => normUtf16Cursor + c.utf16Start), normUtf16Cursor + normalizedPre.length];
			let graphemeNodeUtf16Offsets = null;
			if (!ascii) {
				const rawClusters = segmentGraphemes(raw, locale);
				if (rawClusters.length === clusters.length) graphemeNodeUtf16Offsets = [...rawClusters.map((c) => c.utf16Start), raw.length];
			}
			pushRun({
				charStart: charCursor,
				charEnd: charCursor + clusters.length,
				utf16NormStart: normUtf16Cursor,
				utf16NormEnd: normUtf16Cursor + normalizedPre.length,
				node,
				nodeUtf16Start: 0,
				nodeUtf16End: raw.length,
				graphemeNodeUtf16Offsets,
				graphemeNormUtf16Offsets
			}, normalizedPre);
			hasContent = true;
			const lastChar = normalizedPre[normalizedPre.length - 1];
			lastEmittedWasBreak = lastChar === "\n";
			lastEmittedWasSpace = lastChar === " " || lastChar === "	";
			continue;
		}
		let i = 0;
		while (i < raw.length) {
			const ch = raw[i];
			if (ch === " " || ch === "	" || ch === "\n" || ch === "\r" || ch === "\f") {
				const wsStart = i;
				i += 1;
				while (i < raw.length) {
					const c = raw[i];
					if (c === " " || c === "	" || c === "\n" || c === "\r" || c === "\f") i += 1;
					else break;
				}
				if (hasContent && !pendingBlockBreak && !lastEmittedWasBreak && !lastEmittedWasSpace) {
					if (!pendingSpace) pendingSpace = {
						node,
						nodeUtf16Start: wsStart,
						nodeUtf16End: i
					};
				}
				continue;
			}
			const segStart = i;
			i += 1;
			while (i < raw.length) {
				const c = raw[i];
				if (c === " " || c === "	" || c === "\n" || c === "\r" || c === "\f") break;
				i += 1;
			}
			flushPendingBreak();
			flushPendingSpace();
			const segText = raw.slice(segStart, i);
			if (HTML_WS_RE.test(segText)) continue;
			if (isAsciiSingleUnitText(segText)) {
				const len = segText.length;
				pushRun({
					charStart: charCursor,
					charEnd: charCursor + len,
					utf16NormStart: normUtf16Cursor,
					utf16NormEnd: normUtf16Cursor + len,
					node,
					nodeUtf16Start: segStart,
					nodeUtf16End: i,
					graphemeNodeUtf16Offsets: null,
					graphemeNormUtf16Offsets: null
				}, segText);
			} else {
				const clusters = segmentGraphemes(segText, locale);
				const nodeOffsets = new Array(clusters.length + 1);
				const normOffsets = new Array(clusters.length + 1);
				for (let k = 0; k < clusters.length; k += 1) {
					nodeOffsets[k] = segStart + clusters[k].utf16Start;
					normOffsets[k] = normUtf16Cursor + clusters[k].utf16Start;
				}
				nodeOffsets[clusters.length] = i;
				normOffsets[clusters.length] = normUtf16Cursor + segText.length;
				pushRun({
					charStart: charCursor,
					charEnd: charCursor + clusters.length,
					utf16NormStart: normUtf16Cursor,
					utf16NormEnd: normUtf16Cursor + segText.length,
					node,
					nodeUtf16Start: segStart,
					nodeUtf16End: i,
					graphemeNodeUtf16Offsets: nodeOffsets,
					graphemeNormUtf16Offsets: normOffsets
				}, segText);
			}
			hasContent = true;
			lastEmittedWasBreak = false;
			lastEmittedWasSpace = false;
		}
	}
	return new TextMap(container, textChunks.join(""), charCursor, runs, textNodes, nodeRunsMap, locale);
}
// src/toolbar/toolbar-positioner.ts
function getVisualViewportBounds() {
	if (typeof window === "undefined") return {
		left: 0,
		top: 0,
		width: 1024,
		height: 768
	};
	const vv = window.visualViewport;
	if (vv) return {
		left: vv.offsetLeft,
		top: vv.offsetTop,
		width: vv.width,
		height: vv.height
	};
	return {
		left: 0,
		top: 0,
		width: window.innerWidth,
		height: window.innerHeight
	};
}
/**
* Computes viewport-safe fixed coordinates for the floating toolbar so it stays visible
* on mobile screens (including when soft keyboards shrink visualViewport) and avoids
* covering selected text or bottom selection handles.
*/
function computeToolbarPosition(options) {
	const { anchorRect, toolbarWidth, toolbarHeight, preferredPlacement = "above", gap = 10, handleClearance = 34, viewportPadding = 8, viewport = getVisualViewportBounds() } = options;
	const minX = viewport.left + viewportPadding;
	const maxX = Math.max(minX, viewport.left + viewport.width - toolbarWidth - viewportPadding);
	const minY = viewport.top + viewportPadding;
	const maxY = Math.max(minY, viewport.top + viewport.height - toolbarHeight - viewportPadding);
	const left = clamp(anchorRect.left + anchorRect.width / 2 - toolbarWidth / 2, minX, maxX);
	const aboveTop = anchorRect.top - toolbarHeight - gap;
	const belowTop = anchorRect.bottom + Math.max(gap, handleClearance);
	const fitsAbove = aboveTop >= minY;
	const fitsBelow = belowTop + toolbarHeight <= viewport.top + viewport.height - viewportPadding;
	let placement = preferredPlacement;
	let top;
	if (preferredPlacement === "above") {
		if (fitsAbove) {
			placement = "above";
			top = aboveTop;
		} else if (fitsBelow) {
			placement = "below";
			top = belowTop;
		} else if (anchorRect.top - minY >= viewport.top + viewport.height - viewportPadding - anchorRect.bottom) {
			placement = "above";
			top = minY;
		} else {
			placement = "below";
			top = clamp(belowTop, minY, maxY);
		}
	} else if (fitsBelow) {
		placement = "below";
		top = belowTop;
	} else if (fitsAbove) {
		placement = "above";
		top = aboveTop;
	} else {
		placement = "below";
		top = clamp(belowTop, minY, maxY);
	}
	return {
		left: Math.round(left),
		top: Math.round(top),
		placement
	};
}
// src/toolbar/toolbar-controller.ts
var ToolbarController = class {
	container;
	passageId;
	config;
	highlightsEnabled;
	notesEnabled;
	getContext;
	onOutsideDismiss;
	host = null;
	statusEl = null;
	noteEditing = false;
	currentRect = null;
	visible = false;
	destroyed = false;
	cleanups = [];
	rovingCleanup = null;
	constructor(options) {
		this.container = options.container;
		this.passageId = options.passageId;
		this.config = options.config;
		this.highlightsEnabled = options.highlightsEnabled;
		this.notesEnabled = options.notesEnabled;
		this.getContext = options.getContext;
		this.onOutsideDismiss = options.onOutsideDismiss;
		this.bindGlobalListeners();
	}
	get isVisible() {
		return this.visible;
	}
	get isEditingNote() {
		return this.noteEditing;
	}
	containsTarget(target) {
		return target instanceof Node && (this.host?.contains(target) ?? false);
	}
	show(anchorRect, preserveNoteMode = false) {
		if (this.destroyed) return;
		if (!anchorRect) {
			this.hide();
			return;
		}
		if (!(this.config.enabled ?? true)) return;
		this.currentRect = anchorRect;
		if (!preserveNoteMode) this.noteEditing = false;
		const ctx = this.getContext();
		if (this.config.onShow && !this.config.render && this.config.enabled === false) {
			this.config.onShow(null, ctx, anchorRect);
			return;
		}
		this.ensureHost();
		this.syncMountParent();
		const wasVisible = this.visible;
		this.visible = true;
		this.host.style.display = "block";
		this.renderContents(ctx);
		this.positionHost(anchorRect);
		if (!wasVisible) {
			this.host.removeAttribute("data-tse-open");
			this.host.offsetWidth;
			this.host.setAttribute("data-tse-open", "true");
		}
		this.config.onShow?.(this.host, ctx, anchorRect);
	}
	reposition(anchorRect) {
		if (!this.visible || !this.host || !anchorRect) return;
		this.currentRect = anchorRect;
		this.positionHost(anchorRect);
	}
	hide() {
		if (!this.visible) return;
		this.visible = false;
		this.noteEditing = false;
		this.currentRect = null;
		if (this.host) {
			this.host.style.display = "none";
			this.host.removeAttribute("data-tse-open");
		}
		this.config.onHide?.();
	}
	ensureHost() {
		if (this.host) return;
		const host = markEngineIgnore(document.createElement("div"));
		host.className = "tse-toolbar-host";
		if (this.passageId) host.setAttribute("data-tse-passage", this.passageId);
		host.style.display = "none";
		host.setAttribute("role", "toolbar");
		host.setAttribute("aria-label", "Text selection actions");
		host.setAttribute("focusgroup", "toolbar wrap");
		if (this.container.id) host.setAttribute("aria-controls", this.container.id);
		const stopProp = (e) => {
			e.stopPropagation();
		};
		host.addEventListener("pointerdown", stopProp);
		host.addEventListener("pointerup", stopProp);
		host.addEventListener("touchstart", stopProp, { passive: true });
		host.addEventListener("contextmenu", (e) => e.preventDefault());
		const status = markEngineIgnore(document.createElement("p"));
		status.className = "tse-sr-only";
		status.setAttribute("role", "status");
		status.setAttribute("aria-live", "polite");
		this.host = host;
		this.statusEl = status;
		this.syncMountParent();
	}
	syncMountParent() {
		if (this.destroyed || !this.host || !this.statusEl) return;
		const target = resolvePortalTarget(this.container, this.config.mountTarget);
		if (target) {
			if (this.statusEl.parentNode !== target) target.appendChild(this.statusEl);
			if (this.host.parentNode !== target) target.appendChild(this.host);
		}
	}
	announce(message) {
		if (this.statusEl) this.statusEl.textContent = message;
	}
	renderContents(ctx) {
		if (!this.host) return;
		this.rovingCleanup?.();
		this.rovingCleanup = null;
		if (this.config.render) {
			this.host.setAttribute("data-tse-mode", "custom");
			const custom = this.config.render(ctx);
			this.host.replaceChildren();
			if (custom) {
				markEngineIgnore(custom);
				this.host.appendChild(custom);
			}
			return;
		}
		if (this.noteEditing) {
			this.host.setAttribute("data-tse-mode", "note");
			this.renderNoteEditor(ctx);
			return;
		}
		this.host.setAttribute("data-tse-mode", "bar");
		const active = ctx.activeAnnotation;
		if (active) {
			const resolvedActive = resolveHighlightColor(active.color ?? "yellow");
			this.host.style.setProperty("--tse-active-accent", resolvedActive.border);
		} else this.host.style.removeProperty("--tse-active-accent");
		const row = markEngineIgnore(document.createElement("div"));
		row.className = "tse-toolbar-row";
		const primaryGroup = markEngineIgnore(document.createElement("div"));
		primaryGroup.className = "tse-toolbar-group";
		primaryGroup.setAttribute("role", "group");
		primaryGroup.setAttribute("aria-label", "Annotation actions");
		const buttons = [];
		if (this.highlightsEnabled) {
			const hlBtn = this.createIconButton("highlight", "Highlight", "Highlight selected text", () => {
				if (!active) {
					if (ctx.actions.highlight("yellow")) {
						this.announce("Text highlighted");
						this.renderContents(this.getContext());
						if (this.currentRect) this.positionHost(this.currentRect);
					}
				} else {
					ctx.actions.removeAnnotation(active.id);
					this.announce("Highlight removed");
					this.hide();
				}
			});
			hlBtn.setAttribute("aria-pressed", active ? "true" : "false");
			hlBtn.classList.add("tse-toolbar-btn--highlight");
			primaryGroup.appendChild(hlBtn);
			buttons.push(hlBtn);
		}
		if (this.notesEnabled) {
			const hasNote = Boolean(active?.note);
			const noteLabel = hasNote ? "Edit Note" : "Note";
			const noteBtn = this.createIconButton("note", hasNote ? "Edit" : "Note", noteLabel, () => {
				this.noteEditing = true;
				this.renderContents(this.getContext());
				if (this.currentRect) this.positionHost(this.currentRect);
			});
			if (hasNote) noteBtn.classList.add("tse-toolbar-btn--has-note");
			primaryGroup.appendChild(noteBtn);
			buttons.push(noteBtn);
		}
		if (primaryGroup.childElementCount > 0) row.appendChild(primaryGroup);
		const utilGroup = markEngineIgnore(document.createElement("div"));
		utilGroup.className = "tse-toolbar-group tse-util-group";
		utilGroup.setAttribute("role", "group");
		utilGroup.setAttribute("aria-label", "Selection actions");
		if (active) {
			const removeBtn = this.createIconButton("trash", "", "Remove annotation", () => {
				ctx.actions.removeAnnotation(active.id);
				this.announce("Annotation removed");
				this.hide();
			});
			removeBtn.classList.add("tse-toolbar-btn--icon", "tse-toolbar-btn--danger");
			utilGroup.appendChild(removeBtn);
			buttons.push(removeBtn);
		}
		const clearBtn = this.createIconButton("close", "", "Clear selection", () => {
			ctx.actions.clearSelection();
			this.announce("Selection cleared");
		});
		clearBtn.classList.add("tse-toolbar-btn--icon", "tse-toolbar-btn--muted");
		utilGroup.appendChild(clearBtn);
		buttons.push(clearBtn);
		if (row.childElementCount > 0) row.appendChild(this.createSeparator());
		row.appendChild(utilGroup);
		this.host.replaceChildren(row);
		this.setupRovingTabindexFallback(buttons);
	}
	renderNoteEditor(ctx) {
		if (!this.host) return;
		const wrapper = markEngineIgnore(document.createElement("div"));
		wrapper.className = "tse-note-editor";
		const header = markEngineIgnore(document.createElement("div"));
		header.className = "tse-note-header";
		const titleWrap = markEngineIgnore(document.createElement("span"));
		titleWrap.className = "tse-note-title";
		titleWrap.appendChild(this.createIconSvg("note"));
		const titleText = markEngineIgnore(document.createElement("span"));
		titleText.textContent = ctx.activeAnnotation?.note ? "Edit study note" : "Add study note";
		titleWrap.appendChild(titleText);
		const hint = markEngineIgnore(document.createElement("span"));
		hint.className = "tse-note-hint";
		hint.textContent = "Esc to cancel";
		header.append(titleWrap, hint);
		const textarea = markEngineIgnore(document.createElement("textarea"));
		textarea.className = "tse-note-textarea";
		textarea.placeholder = "Write a study note...";
		textarea.setAttribute("aria-label", "Annotation note text");
		textarea.value = ctx.activeAnnotation?.note ?? "";
		const commitNote = () => {
			const value = textarea.value.trim();
			if (value) {
				ctx.actions.addOrEditNote(value);
				this.announce("Note saved");
				this.noteEditing = false;
				this.renderContents(this.getContext());
				if (this.currentRect) this.positionHost(this.currentRect);
			} else if (ctx.activeAnnotation?.note) {
				ctx.actions.removeAnnotation(ctx.activeAnnotation.id);
				this.announce("Note removed");
				this.hide();
			}
		};
		textarea.addEventListener("keydown", (e) => {
			if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
				e.preventDefault();
				commitNote();
			}
		});
		const actionsRow = markEngineIgnore(document.createElement("div"));
		actionsRow.className = "tse-note-actions";
		const cancelBtn = this.createButton("Cancel", "Cancel note editing", () => {
			this.noteEditing = false;
			this.renderContents(this.getContext());
			if (this.currentRect) this.positionHost(this.currentRect);
		});
		cancelBtn.classList.add("tse-toolbar-btn--muted");
		const saveBtn = this.createButton("Save Note", "Save note", commitNote);
		saveBtn.classList.add("tse-toolbar-btn--primary");
		actionsRow.append(cancelBtn, saveBtn);
		wrapper.append(header, textarea, actionsRow);
		this.host.replaceChildren(wrapper);
		textarea.focus();
	}
	createIconButton(icon, label, ariaLabel, onClick) {
		const btn = this.createButton("", ariaLabel, onClick);
		btn.appendChild(this.createIconSvg(icon));
		if (label) {
			const span = markEngineIgnore(document.createElement("span"));
			span.className = "tse-toolbar-label";
			span.textContent = label;
			btn.appendChild(span);
		}
		return btn;
	}
	createIconSvg(icon) {
		const SVG_NS = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("data-tse-ignore", "true");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("width", "15");
		svg.setAttribute("height", "15");
		svg.setAttribute("fill", "none");
		svg.setAttribute("stroke", "currentColor");
		svg.setAttribute("stroke-width", "2");
		svg.setAttribute("stroke-linecap", "round");
		svg.setAttribute("stroke-linejoin", "round");
		svg.setAttribute("aria-hidden", "true");
		svg.setAttribute("focusable", "false");
		svg.setAttribute("class", "tse-toolbar-icon");
		for (const d of {
			highlight: ["m9 11-6 6v3h9l3-3", "m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"],
			note: ["M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z", "M15 3v4a2 2 0 0 0 2 2h4"],
			trash: [
				"M3 6h18",
				"M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",
				"M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"
			],
			close: ["M18 6 6 18", "m6 6 12 12"]
		}[icon]) {
			const path = document.createElementNS(SVG_NS, "path");
			path.setAttribute("d", d);
			svg.appendChild(path);
		}
		return svg;
	}
	createButton(label, ariaLabel, onClick) {
		const btn = markEngineIgnore(document.createElement("button"));
		btn.type = "button";
		btn.className = "tse-toolbar-btn";
		btn.setAttribute("aria-label", ariaLabel);
		btn.title = ariaLabel;
		if (label) btn.textContent = label;
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			onClick();
		});
		return btn;
	}
	createSeparator() {
		const sep = markEngineIgnore(document.createElement("span"));
		sep.className = "tse-toolbar-sep";
		sep.setAttribute("role", "separator");
		sep.setAttribute("aria-orientation", "vertical");
		return sep;
	}
	setupRovingTabindexFallback(items) {
		if (!this.host || items.length === 0) return;
		if (typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype) return;
		items.forEach((b, i) => {
			b.tabIndex = i === 0 ? 0 : -1;
		});
		const onFocusIn = (e) => {
			const target = e.target;
			if (target instanceof HTMLButtonElement && items.includes(target)) for (const b of items) b.tabIndex = b === target ? 0 : -1;
		};
		const onKeyDown = (e) => {
			const currentIdx = items.findIndex((b) => b === document.activeElement);
			if (currentIdx === -1) return;
			const rtl = this.host && typeof getComputedStyle === "function" ? getComputedStyle(this.host).direction === "rtl" : false;
			let nextIdx = -1;
			if (e.key === "ArrowRight") nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
			else if (e.key === "ArrowLeft") nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
			else if (e.key === "Home") nextIdx = 0;
			else if (e.key === "End") nextIdx = items.length - 1;
			if (nextIdx !== -1) {
				e.preventDefault();
				items[nextIdx]?.focus();
			}
		};
		this.host.addEventListener("focusin", onFocusIn);
		this.host.addEventListener("keydown", onKeyDown);
		this.rovingCleanup = () => {
			this.host?.removeEventListener("focusin", onFocusIn);
			this.host?.removeEventListener("keydown", onKeyDown);
		};
	}
	positionHost(anchorRect) {
		if (!this.host) return;
		const hostRect = this.host.getBoundingClientRect();
		const pos = computeToolbarPosition({
			anchorRect,
			toolbarWidth: this.host.offsetWidth || hostRect.width || 240,
			toolbarHeight: this.host.offsetHeight || hostRect.height || 44,
			preferredPlacement: this.config.placement ?? "above",
			gap: this.config.offset ?? 10
		});
		this.host.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`;
		this.host.setAttribute("data-placement", pos.placement);
	}
	bindGlobalListeners() {
		if (typeof document === "undefined") return;
		const onDocPointerDown = (e) => {
			if (!this.visible) return;
			if (!(this.config.dismissOnOutsideInteraction ?? true)) return;
			const target = e.target;
			if (this.containsTarget(target)) return;
			if (target instanceof Node && this.container.contains(target)) return;
			if (target instanceof Element && target.closest(".tse-handles-layer")) return;
			this.onOutsideDismiss();
		};
		const onKeyDown = (e) => {
			if (!this.visible) return;
			if (e.key === "Escape") {
				if (this.noteEditing) {
					this.noteEditing = false;
					this.renderContents(this.getContext());
					if (this.currentRect) this.positionHost(this.currentRect);
				} else this.onOutsideDismiss();
			}
		};
		const onFullscreenChange = () => {
			this.syncMountParent();
			if (this.visible && this.currentRect) this.positionHost(this.currentRect);
		};
		document.addEventListener("pointerdown", onDocPointerDown, true);
		document.addEventListener("keydown", onKeyDown);
		document.addEventListener("fullscreenchange", onFullscreenChange);
		this.cleanups.push(() => {
			document.removeEventListener("pointerdown", onDocPointerDown, true);
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("fullscreenchange", onFullscreenChange);
		});
	}
	destroy() {
		if (this.destroyed) return;
		this.destroyed = true;
		this.rovingCleanup?.();
		this.rovingCleanup = null;
		for (const cleanup of this.cleanups) cleanup();
		this.cleanups.length = 0;
		this.host?.remove();
		this.statusEl?.remove();
		this.host = null;
		this.statusEl = null;
	}
};
// src/core/events.ts
var TypedEventEmitter = class {
	listeners = /* @__PURE__ */ new Map();
	on(event, listener) {
		let set = this.listeners.get(event);
		if (!set) {
			set = /* @__PURE__ */ new Set();
			this.listeners.set(event, set);
		}
		set.add(listener);
		return () => {
			set?.delete(listener);
			if (set && set.size === 0) this.listeners.delete(event);
		};
	}
	emit(event, ...args) {
		const set = this.listeners.get(event);
		if (!set || set.size === 0) return;
		for (const listener of [...set]) listener(...args);
	}
	clear() {
		this.listeners.clear();
	}
};
// src/core/lifecycle.ts
var LifecycleManager = class {
	container;
	callbacks;
	cleanups = [];
	mutationObserver = null;
	resizeObserver = null;
	mutationRafId = null;
	layoutRafId = null;
	scrollRafId = null;
	destroyed = false;
	constructor(container, callbacks, observeMutations = true) {
		this.container = container;
		this.callbacks = callbacks;
		if (observeMutations && typeof MutationObserver !== "undefined") {
			this.mutationObserver = new MutationObserver((records) => {
				if (this.destroyed) return;
				if (!records.some((record) => !this.isIgnoredMutation(record.target))) return;
				this.scheduleMutation();
			});
			this.mutationObserver.observe(container, {
				childList: true,
				characterData: true,
				subtree: true
			});
		}
		if (typeof ResizeObserver !== "undefined") {
			this.resizeObserver = new ResizeObserver(() => {
				if (!this.destroyed) this.scheduleLayout();
			});
			this.resizeObserver.observe(container);
		}
		if (typeof window !== "undefined") {
			const onResize = () => this.scheduleLayout();
			window.addEventListener("resize", onResize, { passive: true });
			this.cleanups.push(() => window.removeEventListener("resize", onResize));
			if (window.visualViewport) {
				const vv = window.visualViewport;
				vv.addEventListener("resize", onResize, { passive: true });
				vv.addEventListener("scroll", this.onScrollHandler, { passive: true });
				this.cleanups.push(() => {
					vv.removeEventListener("resize", onResize);
					vv.removeEventListener("scroll", this.onScrollHandler);
				});
			}
		}
		for (const target of getScrollableAncestors(container)) {
			target.addEventListener("scroll", this.onScrollHandler, { passive: true });
			this.cleanups.push(() => target.removeEventListener("scroll", this.onScrollHandler));
		}
	}
	addCleanup(fn) {
		if (this.destroyed) {
			fn();
			return;
		}
		this.cleanups.push(fn);
	}
	onScrollHandler = () => {
		if (this.destroyed) return;
		if (this.scrollRafId !== null) return;
		this.scrollRafId = this.raf(() => {
			this.scrollRafId = null;
			if (!this.destroyed) this.callbacks.onScroll();
		});
	};
	scheduleMutation() {
		if (this.mutationRafId !== null) return;
		this.mutationRafId = this.raf(() => {
			this.mutationRafId = null;
			if (!this.destroyed) this.callbacks.onDomMutated();
		});
	}
	scheduleLayout() {
		if (this.layoutRafId !== null) return;
		this.layoutRafId = this.raf(() => {
			this.layoutRafId = null;
			if (!this.destroyed) this.callbacks.onLayoutChange();
		});
	}
	raf(fn) {
		if (typeof requestAnimationFrame === "function") return requestAnimationFrame(fn);
		return setTimeout(fn, 16);
	}
	cancelRaf(id) {
		if (id === null) return;
		if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
		else clearTimeout(id);
	}
	isIgnoredMutation(node) {
		let cur = node;
		while (cur && cur !== this.container) {
			if (cur.nodeType === Node.ELEMENT_NODE && cur.hasAttribute("data-tse-ignore")) return true;
			cur = cur.parentNode;
		}
		return false;
	}
	destroy() {
		if (this.destroyed) return;
		this.destroyed = true;
		this.cancelRaf(this.mutationRafId);
		this.cancelRaf(this.layoutRafId);
		this.cancelRaf(this.scrollRafId);
		this.mutationRafId = null;
		this.layoutRafId = null;
		this.scrollRafId = null;
		this.mutationObserver?.disconnect();
		this.mutationObserver = null;
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		for (let i = this.cleanups.length - 1; i >= 0; i -= 1) this.cleanups[i]();
		this.cleanups.length = 0;
	}
};
// src/core/engine.ts
const DEFAULT_COLORS = [
	"yellow",
	"green",
	"blue",
	"pink",
	"purple"
];
var TextAnnotatorImpl = class {
	passageId;
	container;
	ready;
	instanceId = generateId("inst");
	options;
	events = new TypedEventEmitter();
	state;
	releaseStyles;
	overlayManager;
	handles;
	selectionManager;
	selectionRenderer;
	annotationManager;
	highlightRenderer;
	toolbarController;
	pointerController;
	lifecycle;
	cachedTextMap = null;
	destroyed = false;
	autoScrollRafId = null;
	autoScrollTarget = null;
	constructor(options) {
		if (!options?.container) throw new Error("createTextAnnotator requires a valid DOM container element.");
		if (!options.passageId) throw new Error("createTextAnnotator requires a non-empty passageId.");
		this.options = options;
		this.container = options.container;
		this.passageId = options.passageId;
		this.state = createEngineState(options.passageId);
		this.releaseStyles = acquireEngineStyles();
		this.bindOptionCallbacks();
		const selCfg = options.selection ?? {};
		const annCfg = options.annotations ?? {};
		const tbCfg = options.toolbar ?? {};
		const selectionEnabled = selCfg.enabled ?? true;
		const annotationsEnabled = annCfg.enabled ?? true;
		const highlightsEnabled = annotationsEnabled && (annCfg.highlights ?? true);
		const notesEnabled = annotationsEnabled && (annCfg.notes ?? true);
		const defaultColor = annCfg.defaultColor ?? "yellow";
		const colors = annCfg.colors ?? DEFAULT_COLORS;
		const draggableHandles = selectionEnabled && (selCfg.draggableHandles ?? true);
		const getTextMap = () => {
			if (!this.cachedTextMap) this.cachedTextMap = buildTextMap(this.container, selCfg.locale);
			return this.cachedTextMap;
		};
		this.overlayManager = new OverlayManager(this.container, this.instanceId, options.renderMode ?? "auto", { selectionEnabled });
		this.selectionManager = new SelectionManager({
			state: this.state,
			events: this.events,
			getTextMap,
			selectWordsOnLongPress: selCfg.selectWordsOnLongPress ?? true
		});
		this.handles = draggableHandles ? new SelectionHandles({
			onHandleDragStart: (kind) => {
				this.toolbarController?.hide();
				this.selectionManager.startHandleDrag(kind);
			},
			onHandleDragMove: (kind, clientX, clientY) => {
				this.selectionManager.moveHandleDrag(kind, clientX, clientY);
				this.updateAutoScroll(clientX, clientY);
			},
			onHandleDragEnd: () => {
				this.stopAutoScroll();
				this.selectionManager.endHandleDrag();
				this.syncToolbar();
			},
			onHandleNudge: (kind, delta) => {
				this.selectionManager.nudgeHandle(kind, delta);
				this.syncToolbar();
			}
		}, this.passageId, this.container, tbCfg.mountTarget) : null;
		this.selectionRenderer = new SelectionRenderer(this.overlayManager, this.handles, getTextMap);
		this.annotationManager = new AnnotationManager({
			state: this.state,
			events: this.events,
			getTextMap,
			defaultColor,
			highlightsEnabled,
			notesEnabled,
			persistence: annCfg.persistence
		});
		this.highlightRenderer = new HighlightRenderer(this.overlayManager, getTextMap);
		const toolbarActive = (tbCfg.enabled ?? true) || Boolean(tbCfg.onShow);
		this.toolbarController = toolbarActive ? new ToolbarController({
			container: this.container,
			passageId: this.passageId,
			config: tbCfg,
			highlightsEnabled,
			notesEnabled,
			colors,
			getContext: () => this.buildToolbarContext(colors, defaultColor),
			onOutsideDismiss: () => {
				this.clearSelection();
			}
		}) : null;
		this.selectionManager.setVisualSyncCallback(() => {
			this.syncSelectionVisuals();
		});
		this.annotationManager.setVisualSyncCallback(() => {
			this.syncAnnotationVisuals();
		});
		this.pointerController = new PointerController({
			container: this.container,
			enabled: selectionEnabled,
			longPressDuration: selCfg.longPressDuration ?? 400,
			movementTolerance: selCfg.movementTolerance ?? 10,
			desktopDragSelection: selCfg.desktopDragSelection ?? true,
			doubleClickWordSelection: selCfg.doubleClickWordSelection ?? true,
			suppressContextMenu: selCfg.suppressContextMenu ?? "touch",
			onLongPress: (point) => {
				if (this.destroyed) return false;
				if (this.selectionManager.selectWordAtPoint(point.clientX, point.clientY, true)) {
					this.syncToolbar();
					return true;
				}
				return false;
			},
			onDragStart: (point) => {
				if (this.destroyed) return;
				this.toolbarController?.hide();
				if (point.fromLongPress) this.selectionManager.startDragFromSelection(point.clientX, point.clientY);
				else this.selectionManager.startDragAtPoint(point.clientX, point.clientY);
			},
			onDragMove: (point) => {
				if (this.destroyed) return;
				this.selectionManager.extendDragToPoint(point.clientX, point.clientY);
			},
			onDragEnd: (point) => {
				if (this.destroyed) return;
				this.selectionManager.finishDrag(point.clientX, point.clientY);
				this.syncToolbar();
			},
			onDragCancel: () => {
				if (this.destroyed) return;
				this.stopAutoScroll();
				this.selectionManager.cancelSelection();
				this.toolbarController?.hide();
			},
			onDoubleClick: (point) => {
				if (this.destroyed) return;
				if (this.selectionManager.selectWordAtPointAlways(point.clientX, point.clientY)) this.syncToolbar();
			},
			onTap: (point, event) => {
				if (this.destroyed) return;
				this.handleContainerTap(point.clientX, point.clientY, event);
			}
		});
		this.lifecycle = new LifecycleManager(this.container, {
			onDomMutated: () => {
				this.cachedTextMap = null;
				this.annotationManager.reanchorAll();
				this.syncSelectionVisuals();
				this.syncToolbarPositionOnly();
			},
			onLayoutChange: () => {
				this.syncAllVisuals();
				this.syncToolbarPositionOnly();
			},
			onScroll: () => {
				this.syncAllVisuals();
				this.syncToolbarPositionOnly();
			}
		}, options.observeMutations ?? true);
		getTextMap();
		this.ready = this.annotationManager.initFromPersistence();
	}
	bindOptionCallbacks() {
		const o = this.options;
		if (o.onSelectionStart) this.events.on("selectionstart", o.onSelectionStart);
		if (o.onSelectionChange) this.events.on("selectionchange", o.onSelectionChange);
		if (o.onSelectionComplete) this.events.on("selectioncomplete", o.onSelectionComplete);
		if (o.onSelectionClear) this.events.on("selectionclear", o.onSelectionClear);
		if (o.onSelectionCancel) this.events.on("selectioncancel", o.onSelectionCancel);
		if (o.onAnnotationCreate) this.events.on("annotationcreate", o.onAnnotationCreate);
		if (o.onAnnotationUpdate) this.events.on("annotationupdate", o.onAnnotationUpdate);
		if (o.onAnnotationRemove) this.events.on("annotationremove", o.onAnnotationRemove);
		if (o.onAnnotationsLoad) this.events.on("annotationsload", o.onAnnotationsLoad);
		if (o.onAnnotationTap) this.events.on("annotationtap", o.onAnnotationTap);
		if (o.onError) this.events.on("error", o.onError);
	}
	handleContainerTap(clientX, clientY, event) {
		if (isInteractiveTarget(event.target, this.container)) {
			if (this.state.selection) this.clearSelection();
			return;
		}
		const offset = resolvePointToOffset(this.getOrBuildTextMap(), this.container, clientX, clientY, { forWordHitTest: true });
		if (offset !== null) {
			const hits = this.annotationManager.getAnnotationsAtOffset(offset);
			if (hits.length > 0) {
				const targetAnn = hits[0];
				this.selectionManager.setSelectionOffsets(targetAnn.startOffset, targetAnn.endOffset, "forward", false);
				this.state.activeAnnotationId = targetAnn.id;
				this.events.emit("annotationtap", { ...targetAnn }, event);
				this.syncToolbar();
				return;
			}
		}
		if (this.state.selection || this.toolbarController?.isVisible) this.clearSelection();
	}
	getOrBuildTextMap() {
		if (!this.cachedTextMap) this.cachedTextMap = buildTextMap(this.container, this.options.selection?.locale);
		return this.cachedTextMap;
	}
	buildToolbarContext(colors, defaultColor) {
		const sel = this.getSelection();
		const activeAnnotation = this.state.activeAnnotationId ? this.annotationManager.getAnnotation(this.state.activeAnnotationId) : null;
		const annotationsAtSelection = sel ? this.annotationManager.getAnnotationsOverlapping(sel.startOffset, sel.endOffset) : [];
		const resolvedActive = activeAnnotation ?? (sel ? annotationsAtSelection.find((a) => a.startOffset === sel.startOffset && a.endOffset === sel.endOffset) ?? null : null);
		if (resolvedActive) this.state.activeAnnotationId = resolvedActive.id;
		return {
			selection: sel,
			activeAnnotation: resolvedActive,
			annotationsAtSelection,
			colors,
			actions: {
				highlight: (color) => this.createHighlight({ color: color ?? defaultColor }),
				setColor: (color) => {
					if (resolvedActive) this.updateAnnotation(resolvedActive.id, { color });
					else this.createHighlight({ color });
				},
				addOrEditNote: (note, color) => {
					if (resolvedActive) return this.updateAnnotation(resolvedActive.id, {
						note,
						type: "note",
						...color ? { color } : {}
					});
					return this.createNote(note, { color: color ?? defaultColor });
				},
				removeAnnotation: (id) => {
					const targetId = id ?? resolvedActive?.id;
					if (!targetId) return false;
					return this.removeAnnotation(targetId);
				},
				clearSelection: () => {
					this.clearSelection();
				}
			}
		};
	}
	syncSelectionVisuals() {
		if (this.destroyed) return;
		const showHandles = !this.state.isSelecting || this.state.isDraggingHandle;
		this.selectionRenderer.render(this.state.selection, showHandles);
	}
	syncAnnotationVisuals() {
		if (this.destroyed) return;
		this.highlightRenderer.render(this.annotationManager.getAll(), this.options.annotations?.defaultColor ?? "yellow");
	}
	syncAllVisuals() {
		this.syncAnnotationVisuals();
		this.syncSelectionVisuals();
	}
	getSelectionAnchorRect() {
		const sel = this.state.selection;
		if (!sel) return null;
		const range = createRangeFromOffsets(this.getOrBuildTextMap(), sel.startOffset, sel.endOffset);
		if (!range) return null;
		return getSelectionBoundingRect(getSelectionClientRects(range));
	}
	syncToolbar() {
		if (!this.toolbarController || this.destroyed) return;
		if (this.state.isDraggingHandle || this.state.isSelecting && !this.state.selection) return;
		const rect = this.getSelectionAnchorRect();
		if (!rect) {
			this.toolbarController.hide();
			return;
		}
		this.toolbarController.show(rect);
	}
	syncToolbarPositionOnly() {
		if (!this.toolbarController || !this.toolbarController.isVisible || this.destroyed) return;
		const rect = this.getSelectionAnchorRect();
		if (!rect) {
			this.toolbarController.hide();
			return;
		}
		this.toolbarController.reposition(rect);
	}
	updateAutoScroll(clientX, clientY) {
		this.autoScrollTarget = {
			clientX,
			clientY
		};
		if (this.autoScrollRafId !== null) return;
		const step = () => {
			this.autoScrollRafId = null;
			if (this.destroyed || !this.state.isDraggingHandle || !this.autoScrollTarget) return;
			const { clientY: y } = this.autoScrollTarget;
			const edge = 44;
			let deltaY = 0;
			const vh = typeof window !== "undefined" ? window.innerHeight : 800;
			if (y < edge) deltaY = -Math.ceil((edge - y) / edge * 10);
			else if (y > vh - edge) deltaY = Math.ceil((y - (vh - edge)) / edge * 10);
			if (deltaY !== 0 && typeof window !== "undefined") {
				const scrollables = getScrollableAncestors(this.container);
				let scrolled = false;
				for (const target of scrollables) if (target === window) {
					const docEl = document.documentElement;
					if (docEl && docEl.scrollHeight > window.innerHeight && typeof window.scrollBy === "function") {
						window.scrollBy(0, deltaY);
						scrolled = true;
						break;
					}
				} else if (target instanceof HTMLElement && target.scrollHeight > target.clientHeight) {
					const before = target.scrollTop;
					target.scrollTop += deltaY;
					if (target.scrollTop !== before) {
						scrolled = true;
						break;
					}
				}
				if (scrolled) this.syncAllVisuals();
				if (typeof requestAnimationFrame === "function") this.autoScrollRafId = requestAnimationFrame(step);
			}
		};
		if (typeof requestAnimationFrame === "function") this.autoScrollRafId = requestAnimationFrame(step);
	}
	stopAutoScroll() {
		this.autoScrollTarget = null;
		if (this.autoScrollRafId !== null) {
			if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.autoScrollRafId);
			this.autoScrollRafId = null;
		}
	}
	getSelection() {
		return this.selectionManager.getSelection();
	}
	setSelection(startOffset, endOffset, direction = "forward") {
		if (this.destroyed) return null;
		const sel = this.selectionManager.setSelectionOffsets(startOffset, endOffset, direction, true);
		this.syncToolbar();
		return sel;
	}
	clearSelection() {
		if (this.destroyed) return;
		this.toolbarController?.hide();
		this.selectionManager.clearSelection();
	}
	createHighlight(options) {
		if (this.destroyed) return null;
		return this.annotationManager.createHighlight(options);
	}
	createNote(note, options) {
		if (this.destroyed) return null;
		return this.annotationManager.createNote(note, options);
	}
	updateAnnotation(id, patch) {
		if (this.destroyed) return null;
		return this.annotationManager.updateAnnotation(id, patch);
	}
	removeAnnotation(id) {
		if (this.destroyed) return false;
		const removed = this.annotationManager.removeAnnotation(id);
		if (removed && this.state.activeAnnotationId === null) this.toolbarController?.hide();
		return removed;
	}
	getAnnotation(id) {
		return this.annotationManager.getAnnotation(id);
	}
	getAnnotations() {
		return this.annotationManager.getAll();
	}
	getNotes() {
		return this.annotationManager.getNotes();
	}
	getAnnotationsAtOffset(offset) {
		return this.annotationManager.getAnnotationsAtOffset(offset);
	}
	loadAnnotations(annotations) {
		if (this.destroyed) return;
		this.annotationManager.loadAnnotations(annotations);
	}
	refresh() {
		if (this.destroyed) return;
		this.cachedTextMap = null;
		this.getOrBuildTextMap();
		this.annotationManager.reanchorAll();
		this.syncAllVisuals();
		this.syncToolbarPositionOnly();
	}
	getNormalizedText() {
		return this.getOrBuildTextMap().normalizedText;
	}
	on(event, listener) {
		return this.events.on(event, listener);
	}
	destroy() {
		if (this.destroyed) return;
		this.destroyed = true;
		this.stopAutoScroll();
		this.lifecycle.destroy();
		this.pointerController.destroy();
		this.toolbarController?.destroy();
		this.handles?.destroy();
		this.overlayManager.destroy();
		this.annotationManager.destroy();
		this.events.clear();
		this.cachedTextMap = null;
		this.releaseStyles();
	}
};
function createTextAnnotator(options) {
	return new TextAnnotatorImpl(options);
}
export { createRangeFromOffsets as _, TextMap as a, getSelectionClientRects as b, countGraphemes as c, getParagraphBoundaryAtOffset as d, getWordBoundaryAtOffset as f, createCollapsedRangeAtOffset as g, supportsCustomHighlightApi as h, getVisualViewportBounds as i, segmentGraphemes as l, isWebKitBrowser as m, TypedEventEmitter as n, buildTextMap as o, resolvePointToOffset as p, computeToolbarPosition as r, collectTextTokens as s, createTextAnnotator as t, sliceByGrapheme as u, getHandleAnchorPoints as v, getSelectionBoundingRect as y };
