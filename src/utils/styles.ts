const STYLE_ELEMENT_ID = 'tse-engine-styles'

let styleRefCount = 0

export const HIGHLIGHT_COLOR_PALETTE: Record<
  string,
  { bg: string; overlay: string; border: string; text: string; label: string }
> = {
  yellow: {
    bg: 'rgba(253, 224, 71, 0.55)',
    overlay: 'rgba(253, 224, 71, 0.42)',
    border: '#eab308',
    text: 'inherit',
    label: 'Yellow',
  },
  green: {
    bg: 'rgba(134, 239, 172, 0.55)',
    overlay: 'rgba(134, 239, 172, 0.42)',
    border: '#22c55e',
    text: 'inherit',
    label: 'Green',
  },
  blue: {
    bg: 'rgba(147, 197, 253, 0.55)',
    overlay: 'rgba(147, 197, 253, 0.42)',
    border: '#3b82f6',
    text: 'inherit',
    label: 'Blue',
  },
  pink: {
    bg: 'rgba(249, 168, 212, 0.55)',
    overlay: 'rgba(249, 168, 212, 0.42)',
    border: '#ec4899',
    text: 'inherit',
    label: 'Pink',
  },
  purple: {
    bg: 'rgba(216, 180, 254, 0.55)',
    overlay: 'rgba(216, 180, 254, 0.42)',
    border: '#a855f7',
    text: 'inherit',
    label: 'Purple',
  },
}

const dynamicCustomColorRules = new Set<string>()

export function sanitizeColorKey(color: string): string {
  return color.toLowerCase().replace(/[^a-z0-9_-]/g, '_')
}

export function resolveHighlightColor(color = 'yellow'): {
  key: string
  bg: string
  overlay: string
  border: string
} {
  const preset = HIGHLIGHT_COLOR_PALETTE[color]
  if (preset) {
    return {
      key: color,
      bg: preset.bg,
      overlay: preset.overlay,
      border: preset.border,
    }
  }
  return {
    key: sanitizeColorKey(color),
    bg: color,
    overlay: color,
    border: color,
  }
}

export function ensureCustomHighlightRule(color: string): void {
  if (typeof document === 'undefined' || HIGHLIGHT_COLOR_PALETTE[color]) return
  const key = sanitizeColorKey(color)
  if (dynamicCustomColorRules.has(key)) return
  const styleEl = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null
  if (!styleEl) return
  dynamicCustomColorRules.add(key)
  styleEl.textContent += `\n::highlight(tse-hl-${key}) { background-color: ${color}; }\n`
}

const ENGINE_CSS = `
.custom-selectable,
.tse-selectable {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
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
  mix-blend-mode: multiply;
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
  background: #111827;
  color: #f9fafb;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 10px;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.35), 0 4px 10px -4px rgba(0, 0, 0, 0.25);
  padding: 4px;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  max-width: calc(100vw - 16px);
  box-sizing: border-box;
  -webkit-user-select: none;
  user-select: none;
  touch-action: manipulation;
}

@media (prefers-reduced-motion: no-preference) {
  .tse-toolbar-host {
    transition: opacity 120ms ease, transform 120ms ease;
  }
}

.tse-toolbar-row {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
}

.tse-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tse-toolbar-sep {
  display: inline-block;
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.18);
  border-right: 1px solid transparent;
}

.tse-toolbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-inline-size: 32px;
  min-block-size: 32px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: #f9fafb;
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

@media (pointer: coarse) {
  .tse-toolbar-btn {
    min-inline-size: 40px;
    min-block-size: 40px;
    padding: 0 10px;
  }
}

@media (hover: hover) {
  .tse-toolbar-btn:hover:not([aria-disabled="true"]) {
    background: rgba(255, 255, 255, 0.12);
  }
}

.tse-toolbar-btn[aria-pressed="true"] {
  background: rgba(255, 255, 255, 0.2);
  outline: 1px solid rgba(255, 255, 255, 0.4);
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
  color: #fca5a5;
}

.tse-color-swatch {
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  border: 2px solid rgba(255, 255, 255, 0.75);
  display: inline-block;
  flex-shrink: 0;
}

.tse-note-editor {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  min-width: min(280px, calc(100vw - 32px));
}

.tse-note-textarea {
  width: 100%;
  min-height: 68px;
  padding: 7px 9px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: #1f2937;
  color: #f9fafb;
  font: inherit;
  font-size: 13px;
  resize: vertical;
  box-sizing: border-box;
  -webkit-user-select: text;
  user-select: text;
}

.tse-note-textarea:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}

.tse-note-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.tse-toolbar-btn--primary {
  background: #2563eb;
  color: #ffffff;
}

@media (hover: hover) {
  .tse-toolbar-btn--primary:hover {
    background: #1d4ed8;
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
}
`

export function acquireEngineStyles(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }

  styleRefCount += 1
  if (!document.getElementById(STYLE_ELEMENT_ID)) {
    const style = document.createElement('style')
    style.id = STYLE_ELEMENT_ID
    style.setAttribute('data-tse-ignore', 'true')
    style.textContent = ENGINE_CSS
    document.head.appendChild(style)
  }

  let released = false
  return () => {
    if (released) return
    released = true
    styleRefCount = Math.max(0, styleRefCount - 1)
    if (styleRefCount === 0) {
      document.getElementById(STYLE_ELEMENT_ID)?.remove()
      dynamicCustomColorRules.clear()
    }
  }
}
