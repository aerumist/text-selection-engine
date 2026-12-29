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
