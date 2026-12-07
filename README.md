# text-selection-engine

A zero-dependency, framework-independent TypeScript library for custom text selection, highlights, and notes—built for mobile browsers (targeting Android Chrome) and desktop reading interfaces such as IELTS Reading platforms.

## Why This Exists

On Android Chrome and Android WebView, invoking native browser text selection via long-press triggers the system contextual action toolbar (**Search Google**, **Ask ChatGPT**, **Translate**, **Share**, **Copy**), which standard web applications cannot selectively strip.

`text-selection-engine` suppresses native selection **only inside configured passage containers** and implements a complete, independent selection and annotation pipeline using Pointer Events, `TreeWalker`, Unicode-aware `Intl.Segmenter` boundaries, DOM `Range` geometry, custom draggable selection handles, CSS Custom Highlight API with a positioned overlay rectangle fallback, and an accessible floating toolbar.

## Installation

```bash
pnpm add text-selection-engine
# or
npm install text-selection-engine
```

Optional React adapter (`react >= 18` peer dependency):

```ts
import { AnnotatablePassage, useTextAnnotator } from 'text-selection-engine/react'
```

## Basic Usage

```ts
import {
  createLocalStoragePersistenceAdapter,
  createTextAnnotator,
} from 'text-selection-engine'

const annotator = createTextAnnotator({
  container: document.querySelector('#passage')!,
  passageId: 'reading-01',

  selection: {
    enabled: true,
    longPressDuration: 400,
    movementTolerance: 10,
    selectWordsOnLongPress: true,
    draggableHandles: true,
  },

  annotations: {
    enabled: true,
    highlights: true,
    notes: true,
    defaultColor: 'yellow',
    persistence: createLocalStoragePersistenceAdapter(),
  },

  toolbar: {
    enabled: true,
  },

  onSelectionChange(selection) {
    console.log('Selection:', selection)
  },
})
```

## Configuration

`createTextAnnotator(options: TextAnnotatorOptions)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `container` | `HTMLElement` | *required* | Passage root element. Receives `.custom-selectable` / `.tse-selectable`. |
| `passageId` | `string` | *required* | Stable identifier scoping selection state and persisted annotations. |
| `renderMode` | `'auto' \| 'custom-highlight' \| 'overlay'` | `'auto'` | Uses CSS Custom Highlight API when supported, otherwise positioned overlay rects. |
| `observeMutations` | `boolean` | `true` | Watches passage DOM changes via `MutationObserver` to invalidate text-map cache and re-anchor annotations. |
| `selection.enabled` | `boolean` | `true` | Enables custom selection and native selection suppression on `container`. |
| `selection.longPressDuration` | `number` | `400` | Touch/pen long-press threshold in milliseconds. |
| `selection.movementTolerance` | `number` | `10` | Movement in CSS px before a pending long-press cancels to allow scrolling. |
| `selection.selectWordsOnLongPress` | `boolean` | `true` | Selects the enclosing word on long-press. |
| `selection.draggableHandles` | `boolean` | `true` | Renders draggable start/end selection handles. |
| `selection.desktopDragSelection` | `boolean` | `true` | Enables mouse click-and-drag selection. |
| `selection.doubleClickWordSelection` | `boolean` | `true` | Enables mouse double-click word selection. |
| `selection.suppressContextMenu` | `'touch' \| 'always' \| 'never'` | `'touch'` | Prevents native context menu inside `container`. |
| `selection.locale` | `string` | runtime default | Locale passed to `Intl.Segmenter` for grapheme and word segmentation. |
| `annotations.enabled` | `boolean` | `true` | Enables highlights and notes. |
| `annotations.highlights` | `boolean` | `true` | Allows creating/updating highlights. |
| `annotations.notes` | `boolean` | `true` | Allows creating/editing notes. |
| `annotations.defaultColor` | `HighlightColor` | `'yellow'` | Default color (`'yellow' \| 'green' \| 'blue' \| 'pink' \| 'purple'` or custom CSS color). |
| `annotations.colors` | `HighlightColor[]` | 5 built-ins | Palette offered by the default toolbar. |
| `annotations.persistence` | `AnnotationPersistenceAdapter` | `undefined` | Optional storage adapter for loading/saving annotations. |
| `toolbar.enabled` | `boolean` | `true` | Shows the built-in floating toolbar. |
| `toolbar.placement` | `'above' \| 'below'` | `'above'` | Preferred placement relative to the selection; flips automatically at viewport edges. |
| `toolbar.offset` | `number` | `10` | Gap in CSS px between selection and toolbar. |
| `toolbar.dismissOnOutsideInteraction` | `boolean` | `true` | Dismisses selection/toolbar when clicking outside. |
| `toolbar.render` | `(ctx) => HTMLElement \| null` | `undefined` | Custom DOM renderer inside the floating toolbar host. |
| `toolbar.onShow` / `toolbar.onHide` | callbacks | `undefined` | Headless hooks notified with `ToolbarRenderContext` and selection `DOMRect`. |

Event callbacks (`onSelectionStart`, `onSelectionChange`, `onSelectionComplete`, `onSelectionClear`, `onSelectionCancel`, `onAnnotationCreate`, `onAnnotationUpdate`, `onAnnotationRemove`, `onAnnotationsLoad`, `onAnnotationTap`, `onError`) can be passed in options or subscribed via `annotator.on(event, listener)`.

## Public API

```ts
annotator.ready                          // Promise<void> resolving after initial persistence load
annotator.getSelection()                 // TextSelection | null
annotator.setSelection(start, end, dir?) // Programmatic selection using normalized offsets
annotator.clearSelection()               // Clears active selection and hides handles/toolbar
annotator.createHighlight(options?)      // Creates highlight from selection or explicit offsets
annotator.createNote(note, options?)     // Creates or attaches a note annotation
annotator.updateAnnotation(id, patch)    // Updates color, note text, or type
annotator.removeAnnotation(id)           // Removes an annotation
annotator.getAnnotation(id)              // Gets a single annotation by id
annotator.getAnnotations()               // Returns all annotations sorted by offset
annotator.getNotes()                     // Returns note annotations
annotator.getAnnotationsAtOffset(offset) // Returns overlapping annotations (innermost first)
annotator.loadAnnotations(annotations)   // Restores and re-anchors external annotations
annotator.refresh()                      // Rebuilds text map and re-renders visuals
annotator.getNormalizedText()            // Returns normalized passage string
annotator.on(event, handler)             // Returns unsubscribe function
annotator.destroy()                      // Removes all listeners, observers, overlays, and styles
```

### Selection & Annotation Shapes

```ts
interface TextSelection {
  passageId: string
  startOffset: number
  endOffset: number
  selectedText: string
  direction: 'forward' | 'backward'
}

interface TextAnnotation {
  id: string
  passageId: string
  startOffset: number
  endOffset: number
  selectedText: string
  type: 'highlight' | 'note'
  color?: string
  note?: string
  createdAt: string
  updatedAt: string
}
```

Offsets are **passage-relative grapheme-cluster indices** over the normalized `TreeWalker` text representation, ensuring surrogate pairs (`🌍`) and combining sequences (`e\u0301`) are never split across selection or DOM `Range` boundaries.

## Custom Toolbar Integration

### Option 1: Replace the toolbar body while keeping positioning & outside-dismissal

```ts
createTextAnnotator({
  container,
  passageId: 'reading-01',
  toolbar: {
    render(ctx) {
      const bar = document.createElement('div')
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = ctx.activeAnnotation ? 'Remove' : 'Highlight'
      btn.onclick = () =>
        ctx.activeAnnotation
          ? ctx.actions.removeAnnotation()
          : ctx.actions.highlight('yellow')
      bar.appendChild(btn)
      return bar
    },
  },
})
```

### Option 2: Fully headless external toolbar (e.g., React/Vue state)

```ts
createTextAnnotator({
  container,
  passageId: 'reading-01',
  toolbar: {
    enabled: false,
    onShow(_el, ctx, rect) {
      showMyAppToolbar(ctx, rect)
    },
    onHide() {
      hideMyAppToolbar()
    },
  },
})
```

## Annotation Persistence

Implement `AnnotationPersistenceAdapter` for any backend (REST, IndexedDB, GraphQL) or use the built-in adapters:

```ts
import type { AnnotationPersistenceAdapter, TextAnnotation } from 'text-selection-engine'

const apiAdapter: AnnotationPersistenceAdapter = {
  async load(passageId) {
    const res = await fetch(`/api/passages/${encodeURIComponent(passageId)}/annotations`)
    return res.json()
  },
  async save(passageId, annotations) {
    await fetch(`/api/passages/${encodeURIComponent(passageId)}/annotations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotations),
    })
  },
  // Optional granular hooks (used instead of debounced save() when defined):
  async create(annotation: TextAnnotation) { /* POST */ },
  async update(annotation: TextAnnotation) { /* PATCH */ },
  async delete(passageId: string, id: string) { /* DELETE */ },
}
```

## React Adapter

```tsx
import { useState } from 'react'
import { AnnotatablePassage } from 'text-selection-engine/react'
import type { TextAnnotation } from 'text-selection-engine'

export function ReadingSection({ passage }: { passage: string }) {
  const [annotations, setAnnotations] = useState<TextAnnotation[]>([])

  return (
    <AnnotatablePassage
      passageId="reading-01"
      content={<p>{passage}</p>}
      annotations={annotations}
      onAnnotationChange={setAnnotations}
    />
  )
}
```

Pointer processing, handle dragging, and text-map caching run outside React's render cycle so React does not re-render during pointer movement. For lower-level control, use `useTextAnnotator(containerRef, options)`.

## Penciled Compatibility Investigation

We evaluated [`marcellosso/penciled`](https://github.com/marcellosso/penciled) (`v0.5.3`) as part of the architecture review:

- `penciled` relies exclusively on the **CSS Custom Highlight API** (`CSS.highlights`) and returns an inert no-op instance on browsers without it, whereas this library requires an overlay rectangle fallback (`renderMode: 'overlay'` / `'auto'`) for older Android WebViews and browsers.
- `penciled` uses `@floating-ui/dom` in its UI package and couples `annotate()` to native `window.getSelection()` / `selectionchange` listeners, which conflicts with suppressing native Android text selection.
- `penciled` stores its own `{ version, quote, prefix, suffix, start, end }` schema rather than `{ passageId, startOffset, endOffset, selectedText, type, color, note }`.

Accordingly, `text-selection-engine` implements its own zero-dependency annotation, re-anchoring, persistence, and dual-mode renderer directly while remaining completely independent of `penciled`.

## Browser Support & Limitations

| Browser | Highlight Mode | Status |
| --- | --- | --- |
| Android Chrome 105+ | CSS Custom Highlight API | Primary target; native selection suppressed on container via `user-select: none`, `-webkit-touch-callout: none`, `selectstart`, and `contextmenu` guards. |
| Android WebView (< 105 or restricted) | Positioned overlay rects | Automatic fallback when `CSS.highlights` is absent. |
| Desktop Chrome / Edge 105+ | CSS Custom Highlight API | Verified in headless Chromium (desktop + mobile touch emulation). |
| Firefox 149+ / < 149 | Custom Highlight / Overlay | Overlay fallback activates automatically below Firefox 149. |
| Safari / iOS Safari 17.2+ | CSS Custom Highlight API | Requires `-webkit-user-select: none` and `-webkit-touch-callout: none` (included). |

**Known Limitations & Verification Scope:**

- Automated tests in this repository verify unit logic in JSDOM (`vitest`) and real browser behavior in **headless desktop Chromium with mobile touch emulation** (`playwright-core`).
- **Physical Android Chrome / Android WebView verification** cannot be claimed from desktop emulation alone—OEM Android skins and Chrome versions can have subtle differences in `contextmenu` / `pointercancel` / link long-press suppression. Always run the manual checklist below on a physical Android device before production release.
- Overlay rectangle fallback (`renderMode: 'overlay'`) renders translucent rectangles over text using `mix-blend-mode: multiply`; on dark-background themes without `CSS.highlights`, customize `.tse-highlight-rect` opacity as needed.

## Running Tests & Playground

```bash
pnpm install
pnpm run typecheck
pnpm run build
pnpm test          # Vitest unit tests (14 tests)
pnpm run test:e2e  # Playwright Chromium integration tests
```

Start the local IELTS Reading playground:

```bash
node examples/serve.mjs
# Open http://127.0.0.1:4173
```

### Android Device Manual Test Procedure

1. Build the library (`pnpm run build`) and run `node examples/serve.mjs` on your development machine (or expose port `4173` via `adb reverse tcp:4173 tcp:4173` over USB debugging).
2. Open `http://127.0.0.1:4173` in **Android Chrome** on a physical Android phone/tablet.
3. **Native toolbar suppression:** Long-press a word in Passage 1 for ~500 ms. Confirm the native Android toolbar (*Search Google / Ask ChatGPT / Translate / Share / Copy*) does **not** appear and `Native selection length` stays `0`.
4. **Word selection & handles:** Confirm the long-pressed word highlights with blue start/end teardrop handles and the floating toolbar appears above the word without overflowing the screen.
5. **Handle dragging & multiline/multi-paragraph:** Drag the end handle down across multiple lines and across a paragraph break; confirm smooth tracking without page scroll hijacking.
6. **Scrolling:** Swipe vertically quickly across the passage; confirm normal scrolling works without triggering accidental selections.
7. **Inline links, inputs, and buttons:** Long-press a word inside the inline link (`see field study notes`) and verify it selects without navigating; tap the link normally and verify it navigates; tap the gap-fill `<input>` and `Check` button and verify typing and submission work normally.
8. **Highlights, notes & persistence:** Highlight text, change colors, add a note (verify the toolbar remains visible above the Android soft keyboard via `visualViewport`), reload the page, and confirm annotations restore.
