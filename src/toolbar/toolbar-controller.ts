import type { HighlightColor, ToolbarConfig, ToolbarRenderContext } from '../types'
import { markEngineIgnore } from '../utils/dom'
import { resolveHighlightColor } from '../utils/styles'
import { computeToolbarPosition } from './toolbar-positioner'

export interface ToolbarControllerOptions {
  container: HTMLElement
  passageId?: string
  config: ToolbarConfig
  highlightsEnabled: boolean
  notesEnabled: boolean
  colors: HighlightColor[]
  getContext: () => ToolbarRenderContext
  onOutsideDismiss: () => void
}

export class ToolbarController {
  private readonly container: HTMLElement
  private readonly passageId?: string
  private readonly config: ToolbarConfig
  private readonly highlightsEnabled: boolean
  private readonly notesEnabled: boolean
  private readonly colors: HighlightColor[]
  private readonly getContext: () => ToolbarRenderContext
  private readonly onOutsideDismiss: () => void

  private host: HTMLDivElement | null = null
  private statusEl: HTMLParagraphElement | null = null
  private noteEditing = false
  private currentRect: DOMRect | null = null
  private visible = false
  private destroyed = false
  private readonly cleanups: Array<() => void> = []
  private rovingCleanup: (() => void) | null = null

  constructor(options: ToolbarControllerOptions) {
    this.container = options.container
    this.passageId = options.passageId
    this.config = options.config
    this.highlightsEnabled = options.highlightsEnabled
    this.notesEnabled = options.notesEnabled
    this.colors = options.colors
    this.getContext = options.getContext
    this.onOutsideDismiss = options.onOutsideDismiss

    this.bindGlobalListeners()
  }

  get isVisible(): boolean {
    return this.visible
  }

  get isEditingNote(): boolean {
    return this.noteEditing
  }

  containsTarget(target: EventTarget | null): boolean {
    return target instanceof Node && (this.host?.contains(target) ?? false)
  }

  show(anchorRect: DOMRect | null, preserveNoteMode = false): void {
    if (this.destroyed) return
    if (!anchorRect) {
      this.hide()
      return
    }

    const enabled = this.config.enabled ?? true
    if (!enabled) return

    this.currentRect = anchorRect
    if (!preserveNoteMode) {
      this.noteEditing = false
    }

    const ctx = this.getContext()

    if (this.config.onShow && !this.config.render && this.config.enabled === false) {
      this.config.onShow(null, ctx, anchorRect)
      return
    }

    this.ensureHost()
    this.renderContents(ctx)

    this.visible = true
    this.host!.style.display = 'block'
    this.positionHost(anchorRect)

    this.config.onShow?.(this.host, ctx, anchorRect)
  }

  reposition(anchorRect: DOMRect | null): void {
    if (!this.visible || !this.host || !anchorRect) return
    this.currentRect = anchorRect
    this.positionHost(anchorRect)
  }

  hide(): void {
    if (!this.visible) return
    this.visible = false
    this.noteEditing = false
    this.currentRect = null
    if (this.host) {
      this.host.style.display = 'none'
    }
    this.config.onHide?.()
  }

  private ensureHost(): void {
    if (this.host) return

    const host = markEngineIgnore(document.createElement('div'))
    host.className = 'tse-toolbar-host'
    if (this.passageId) host.setAttribute('data-tse-passage', this.passageId)
    host.style.display = 'none'
    host.setAttribute('role', 'toolbar')
    host.setAttribute('aria-label', 'Text selection actions')
    host.setAttribute('focusgroup', 'toolbar wrap')
    if (this.container.id) {
      host.setAttribute('aria-controls', this.container.id)
    }

    // Prevent toolbar pointer interactions from initiating passage selection or dismissing toolbar
    const stopProp = (e: Event) => {
      e.stopPropagation()
    }
    host.addEventListener('pointerdown', stopProp)
    host.addEventListener('pointerup', stopProp)
    host.addEventListener('touchstart', stopProp, { passive: true })
    host.addEventListener('contextmenu', (e) => e.preventDefault())

    const status = markEngineIgnore(document.createElement('p'))
    status.className = 'tse-sr-only'
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    document.body.appendChild(status)

    document.body.appendChild(host)
    this.host = host
    this.statusEl = status
  }

  private announce(message: string): void {
    if (this.statusEl) {
      this.statusEl.textContent = message
    }
  }

  private renderContents(ctx: ToolbarRenderContext): void {
    if (!this.host) return
    this.rovingCleanup?.()
    this.rovingCleanup = null

    if (this.config.render) {
      const custom = this.config.render(ctx)
      this.host.replaceChildren()
      if (custom) {
        markEngineIgnore(custom)
        this.host.appendChild(custom)
      }
      return
    }

    if (this.noteEditing) {
      this.renderNoteEditor(ctx)
      return
    }

    const row = markEngineIgnore(document.createElement('div'))
    row.className = 'tse-toolbar-row'

    const primaryGroup = markEngineIgnore(document.createElement('div'))
    primaryGroup.className = 'tse-toolbar-group'
    primaryGroup.setAttribute('role', 'group')
    primaryGroup.setAttribute('aria-label', 'Annotation actions')

    const active = ctx.activeAnnotation
    const buttons: HTMLButtonElement[] = []

    if (this.highlightsEnabled) {
      const hlBtn = this.createButton(
        active ? 'Highlighted' : 'Highlight',
        active ? 'Highlighted' : 'Highlight selected text',
        () => {
          if (!active) {
            const created = ctx.actions.highlight()
            if (created) {
              this.announce('Text highlighted')
              this.renderContents(this.getContext())
              if (this.currentRect) this.positionHost(this.currentRect)
            }
          } else {
            ctx.actions.removeAnnotation(active.id)
            this.announce('Highlight removed')
            this.hide()
          }
        },
      )
      hlBtn.setAttribute('aria-pressed', active ? 'true' : 'false')
      primaryGroup.appendChild(hlBtn)
      buttons.push(hlBtn)

      // Color swatches
      const colorGroup = markEngineIgnore(document.createElement('div'))
      colorGroup.className = 'tse-toolbar-group'
      colorGroup.setAttribute('role', 'group')
      colorGroup.setAttribute('aria-label', 'Highlight color')

      for (const color of this.colors) {
        const resolved = resolveHighlightColor(color)
        const swatchBtn = this.createButton('', `Highlight ${color}`, () => {
          ctx.actions.setColor(color)
          this.announce(`Highlight color ${color}`)
          this.renderContents(this.getContext())
          if (this.currentRect) this.positionHost(this.currentRect)
        })
        swatchBtn.setAttribute(
          'aria-pressed',
          active?.color === color ? 'true' : 'false',
        )
        const swatch = markEngineIgnore(document.createElement('span'))
        swatch.className = 'tse-color-swatch'
        swatch.setAttribute('aria-hidden', 'true')
        swatch.style.backgroundColor = resolved.border
        swatchBtn.appendChild(swatch)
        colorGroup.appendChild(swatchBtn)
        buttons.push(swatchBtn)
      }

      row.appendChild(primaryGroup)
      row.appendChild(this.createSeparator())
      row.appendChild(colorGroup)
    } else {
      row.appendChild(primaryGroup)
    }

    if (this.notesEnabled) {
      const noteLabel = active?.note ? 'Edit Note' : 'Note'
      const noteBtn = this.createButton(noteLabel, noteLabel, () => {
        this.noteEditing = true
        this.renderContents(this.getContext())
        if (this.currentRect) this.positionHost(this.currentRect)
      })
      primaryGroup.appendChild(noteBtn)
      buttons.push(noteBtn)
    }

    const utilGroup = markEngineIgnore(document.createElement('div'))
    utilGroup.className = 'tse-toolbar-group'
    utilGroup.setAttribute('role', 'group')
    utilGroup.setAttribute('aria-label', 'Selection actions')

    if (active) {
      const removeBtn = this.createButton('Remove', 'Remove annotation', () => {
        ctx.actions.removeAnnotation(active.id)
        this.announce('Annotation removed')
        this.hide()
      })
      removeBtn.classList.add('tse-toolbar-btn--danger')
      utilGroup.appendChild(removeBtn)
      buttons.push(removeBtn)
    }

    const clearBtn = this.createButton('Clear', 'Clear selection', () => {
      ctx.actions.clearSelection()
      this.announce('Selection cleared')
    })
    utilGroup.appendChild(clearBtn)
    buttons.push(clearBtn)

    row.appendChild(this.createSeparator())
    row.appendChild(utilGroup)

    this.host.replaceChildren(row)
    this.setupRovingTabindexFallback(buttons)
  }

  private renderNoteEditor(ctx: ToolbarRenderContext): void {
    if (!this.host) return
    const wrapper = markEngineIgnore(document.createElement('div'))
    wrapper.className = 'tse-note-editor'

    const textarea = markEngineIgnore(document.createElement('textarea'))
    textarea.className = 'tse-note-textarea'
    textarea.placeholder = 'Write a study note...'
    textarea.setAttribute('aria-label', 'Annotation note text')
    textarea.value = ctx.activeAnnotation?.note ?? ''

    const actionsRow = markEngineIgnore(document.createElement('div'))
    actionsRow.className = 'tse-note-actions'

    const cancelBtn = this.createButton('Cancel', 'Cancel note editing', () => {
      this.noteEditing = false
      this.renderContents(this.getContext())
      if (this.currentRect) this.positionHost(this.currentRect)
    })

    const saveBtn = this.createButton('Save Note', 'Save note', () => {
      const value = textarea.value.trim()
      if (value) {
        ctx.actions.addOrEditNote(value)
        this.announce('Note saved')
        this.noteEditing = false
        this.renderContents(this.getContext())
        if (this.currentRect) this.positionHost(this.currentRect)
      } else if (ctx.activeAnnotation?.note) {
        // Clearing note text removes note if already annotated
        ctx.actions.removeAnnotation(ctx.activeAnnotation.id)
        this.announce('Note removed')
        this.hide()
      }
    })
    saveBtn.classList.add('tse-toolbar-btn--primary')

    actionsRow.append(cancelBtn, saveBtn)
    wrapper.append(textarea, actionsRow)
    this.host.replaceChildren(wrapper)

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => textarea.focus())
    } else {
      textarea.focus()
    }
  }

  private createButton(label: string, ariaLabel: string, onClick: () => void): HTMLButtonElement {
    const btn = markEngineIgnore(document.createElement('button'))
    btn.type = 'button'
    btn.className = 'tse-toolbar-btn'
    btn.setAttribute('aria-label', ariaLabel)
    btn.title = ariaLabel
    if (label) {
      btn.textContent = label
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      onClick()
    })
    return btn
  }

  private createSeparator(): HTMLSpanElement {
    const sep = markEngineIgnore(document.createElement('span'))
    sep.className = 'tse-toolbar-sep'
    sep.setAttribute('role', 'separator')
    sep.setAttribute('aria-orientation', 'vertical')
    return sep
  }

  private setupRovingTabindexFallback(items: HTMLButtonElement[]): void {
    if (!this.host || items.length === 0) return
    if (typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype) {
      return
    }

    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1
    })

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (target instanceof HTMLButtonElement && items.includes(target)) {
        for (const b of items) {
          b.tabIndex = b === target ? 0 : -1
        }
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const currentIdx = items.findIndex((b) => b === document.activeElement)
      if (currentIdx === -1) return

      const rtl =
        this.host && typeof getComputedStyle === 'function'
          ? getComputedStyle(this.host).direction === 'rtl'
          : false

      let nextIdx = -1
      if (e.key === 'ArrowRight') {
        nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length
      } else if (e.key === 'ArrowLeft') {
        nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length
      } else if (e.key === 'Home') {
        nextIdx = 0
      } else if (e.key === 'End') {
        nextIdx = items.length - 1
      }

      if (nextIdx !== -1) {
        e.preventDefault()
        items[nextIdx]?.focus()
      }
    }

    this.host.addEventListener('focusin', onFocusIn)
    this.host.addEventListener('keydown', onKeyDown)
    this.rovingCleanup = () => {
      this.host?.removeEventListener('focusin', onFocusIn)
      this.host?.removeEventListener('keydown', onKeyDown)
    }
  }

  private positionHost(anchorRect: DOMRect): void {
    if (!this.host) return
    const hostRect = this.host.getBoundingClientRect()
    const pos = computeToolbarPosition({
      anchorRect,
      toolbarWidth: hostRect.width || 240,
      toolbarHeight: hostRect.height || 44,
      preferredPlacement: this.config.placement ?? 'above',
      gap: this.config.offset ?? 10,
    })
    this.host.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`
    this.host.setAttribute('data-placement', pos.placement)
  }

  private bindGlobalListeners(): void {
    if (typeof document === 'undefined') return

    const onDocPointerDown = (e: PointerEvent) => {
      if (!this.visible) return
      if (!(this.config.dismissOnOutsideInteraction ?? true)) return
      const target = e.target
      if (this.containsTarget(target)) return
      if (target instanceof Node && this.container.contains(target)) return
      if (target instanceof Element && target.closest('.tse-handles-layer')) return
      this.onOutsideDismiss()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.visible) return
      if (e.key === 'Escape') {
        if (this.noteEditing) {
          this.noteEditing = false
          this.renderContents(this.getContext())
          if (this.currentRect) this.positionHost(this.currentRect)
        } else {
          this.onOutsideDismiss()
        }
      }
    }

    document.addEventListener('pointerdown', onDocPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    this.cleanups.push(() => {
      document.removeEventListener('pointerdown', onDocPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    })
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.rovingCleanup?.()
    this.rovingCleanup = null
    for (const cleanup of this.cleanups) {
      cleanup()
    }
    this.cleanups.length = 0
    this.host?.remove()
    this.statusEl?.remove()
    this.host = null
    this.statusEl = null
  }
}
