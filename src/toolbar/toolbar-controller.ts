import type {
  HighlightColor,
  ToolbarConfig,
  ToolbarRenderContext,
} from "../types";
import { markEngineIgnore, resolvePortalTarget } from "../utils/dom";
import { resolveHighlightColor } from "../utils/styles";
import { computeToolbarPosition } from "./toolbar-positioner";

export interface ToolbarControllerOptions {
  container: HTMLElement;
  passageId?: string;
  config: ToolbarConfig;
  highlightsEnabled: boolean;
  notesEnabled: boolean;
  colors?: HighlightColor[];
  getContext: () => ToolbarRenderContext;
  onOutsideDismiss: () => void;
}

export class ToolbarController {
  private readonly container: HTMLElement;
  private readonly passageId?: string;
  private readonly config: ToolbarConfig;
  private readonly highlightsEnabled: boolean;
  private readonly notesEnabled: boolean;
  private readonly getContext: () => ToolbarRenderContext;
  private readonly onOutsideDismiss: () => void;

  private host: HTMLDivElement | null = null;
  private statusEl: HTMLParagraphElement | null = null;
  private noteEditing = false;
  private currentRect: DOMRect | null = null;
  private visible = false;
  private destroyed = false;
  private readonly cleanups: Array<() => void> = [];
  private rovingCleanup: (() => void) | null = null;

  constructor(options: ToolbarControllerOptions) {
    this.container = options.container;
    this.passageId = options.passageId;
    this.config = options.config;
    this.highlightsEnabled = options.highlightsEnabled;
    this.notesEnabled = options.notesEnabled;
    this.getContext = options.getContext;
    this.onOutsideDismiss = options.onOutsideDismiss;

    this.bindGlobalListeners();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  get isEditingNote(): boolean {
    return this.noteEditing;
  }

  containsTarget(target: EventTarget | null): boolean {
    return target instanceof Node && (this.host?.contains(target) ?? false);
  }

  show(anchorRect: DOMRect | null, preserveNoteMode = false): void {
    if (this.destroyed) return;
    if (!anchorRect) {
      this.hide();
      return;
    }

    const enabled = this.config.enabled ?? true;
    if (!enabled) return;

    this.currentRect = anchorRect;
    if (!preserveNoteMode) {
      this.noteEditing = false;
    }

    const ctx = this.getContext();

    if (
      this.config.onShow &&
      !this.config.render &&
      this.config.enabled === false
    ) {
      this.config.onShow(null, ctx, anchorRect);
      return;
    }

    this.ensureHost();
    this.syncMountParent();
    const wasVisible = this.visible;
    this.visible = true;
    this.host!.style.display = "block";
    this.renderContents(ctx);
    this.positionHost(anchorRect);

    if (!wasVisible) {
      this.host!.removeAttribute("data-tse-open");
      void this.host!.offsetWidth;
      this.host!.setAttribute("data-tse-open", "true");
    }

    this.config.onShow?.(this.host, ctx, anchorRect);
  }

  reposition(anchorRect: DOMRect | null): void {
    if (!this.visible || !this.host || !anchorRect) return;
    this.currentRect = anchorRect;
    this.positionHost(anchorRect);
  }

  hide(): void {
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

  private ensureHost(): void {
    if (this.host) return;

    const host = markEngineIgnore(document.createElement("div"));
    host.className = "tse-toolbar-host";
    if (this.passageId) host.setAttribute("data-tse-passage", this.passageId);
    host.style.display = "none";
    host.setAttribute("role", "toolbar");
    host.setAttribute("aria-label", "Text selection actions");
    host.setAttribute("focusgroup", "toolbar wrap");
    if (this.container.id) {
      host.setAttribute("aria-controls", this.container.id);
    }

    // Prevent toolbar pointer interactions from initiating passage selection or dismissing toolbar
    const stopProp = (e: Event) => {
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

  private syncMountParent(): void {
    if (this.destroyed || !this.host || !this.statusEl) return;
    const target = resolvePortalTarget(this.container, this.config.mountTarget);
    if (target) {
      if (this.statusEl.parentNode !== target) {
        target.appendChild(this.statusEl);
      }
      if (this.host.parentNode !== target) {
        target.appendChild(this.host);
      }
    }
  }

  private announce(message: string): void {
    if (this.statusEl) {
      this.statusEl.textContent = message;
    }
  }

  private renderContents(ctx: ToolbarRenderContext): void {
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
    } else {
      this.host.style.removeProperty("--tse-active-accent");
    }

    const row = markEngineIgnore(document.createElement("div"));
    row.className = "tse-toolbar-row";

    const primaryGroup = markEngineIgnore(document.createElement("div"));
    primaryGroup.className = "tse-toolbar-group";
    primaryGroup.setAttribute("role", "group");
    primaryGroup.setAttribute("aria-label", "Annotation actions");

    const buttons: HTMLButtonElement[] = [];

    if (this.highlightsEnabled) {
      const hlBtn = this.createIconButton(
        "highlight",
        "Highlight",
        "Highlight selected text",
        () => {
          if (!active) {
            const created = ctx.actions.highlight("yellow");
            if (created) {
              this.announce("Text highlighted");
              this.renderContents(this.getContext());
              if (this.currentRect) this.positionHost(this.currentRect);
            }
          } else {
            ctx.actions.removeAnnotation(active.id);
            this.announce("Highlight removed");
            this.hide();
          }
        },
      );
      hlBtn.setAttribute("aria-pressed", active ? "true" : "false");
      hlBtn.classList.add("tse-toolbar-btn--highlight");
      primaryGroup.appendChild(hlBtn);
      buttons.push(hlBtn);
    }

    if (this.notesEnabled) {
      const hasNote = Boolean(active?.note);
      const noteLabel = hasNote ? "Edit Note" : "Note";
      const noteBtn = this.createIconButton(
        "note",
        hasNote ? "Edit" : "Note",
        noteLabel,
        () => {
          this.noteEditing = true;
          this.renderContents(this.getContext());
          if (this.currentRect) this.positionHost(this.currentRect);
        },
      );
      if (hasNote) {
        noteBtn.classList.add("tse-toolbar-btn--has-note");
      }
      primaryGroup.appendChild(noteBtn);
      buttons.push(noteBtn);
    }

    if (primaryGroup.childElementCount > 0) {
      row.appendChild(primaryGroup);
    }

    const utilGroup = markEngineIgnore(document.createElement("div"));
    utilGroup.className = "tse-toolbar-group tse-util-group";
    utilGroup.setAttribute("role", "group");
    utilGroup.setAttribute("aria-label", "Selection actions");

    if (active) {
      const removeBtn = this.createIconButton(
        "trash",
        "",
        "Remove annotation",
        () => {
          ctx.actions.removeAnnotation(active.id);
          this.announce("Annotation removed");
          this.hide();
        },
      );
      removeBtn.classList.add(
        "tse-toolbar-btn--icon",
        "tse-toolbar-btn--danger",
      );
      utilGroup.appendChild(removeBtn);
      buttons.push(removeBtn);
    }

    const clearBtn = this.createIconButton(
      "close",
      "",
      "Clear selection",
      () => {
        ctx.actions.clearSelection();
        this.announce("Selection cleared");
      },
    );
    clearBtn.classList.add("tse-toolbar-btn--icon", "tse-toolbar-btn--muted");
    utilGroup.appendChild(clearBtn);
    buttons.push(clearBtn);

    if (row.childElementCount > 0) {
      row.appendChild(this.createSeparator());
    }
    row.appendChild(utilGroup);

    this.host.replaceChildren(row);
    this.setupRovingTabindexFallback(buttons);
  }

  private renderNoteEditor(ctx: ToolbarRenderContext): void {
    if (!this.host) return;
    const wrapper = markEngineIgnore(document.createElement("div"));
    wrapper.className = "tse-note-editor";

    const header = markEngineIgnore(document.createElement("div"));
    header.className = "tse-note-header";

    const titleWrap = markEngineIgnore(document.createElement("span"));
    titleWrap.className = "tse-note-title";
    titleWrap.appendChild(this.createIconSvg("note"));
    const titleText = markEngineIgnore(document.createElement("span"));
    titleText.textContent = ctx.activeAnnotation?.note
      ? "Edit study note"
      : "Add study note";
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
        // Clearing note text removes note if already annotated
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

    // Focus synchronously inside the user-gesture click handler so iPadOS WKWebView opens the virtual keyboard.
    textarea.focus();
  }

  private createIconButton(
    icon: "highlight" | "note" | "trash" | "close",
    label: string,
    ariaLabel: string,
    onClick: () => void,
  ): HTMLButtonElement {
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

  private createIconSvg(
    icon: "highlight" | "note" | "trash" | "close",
  ): SVGSVGElement {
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

    const pathsByIcon: Record<typeof icon, string[]> = {
      highlight: [
        "m9 11-6 6v3h9l3-3",
        "m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
      ],
      note: [
        "M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z",
        "M15 3v4a2 2 0 0 0 2 2h4",
      ],
      trash: [
        "M3 6h18",
        "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",
        "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",
      ],
      close: ["M18 6 6 18", "m6 6 12 12"],
    };

    for (const d of pathsByIcon[icon]) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    }

    return svg;
  }

  private createButton(
    label: string,
    ariaLabel: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = markEngineIgnore(document.createElement("button"));
    btn.type = "button";
    btn.className = "tse-toolbar-btn";
    btn.setAttribute("aria-label", ariaLabel);
    btn.title = ariaLabel;
    if (label) {
      btn.textContent = label;
    }
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private createSeparator(): HTMLSpanElement {
    const sep = markEngineIgnore(document.createElement("span"));
    sep.className = "tse-toolbar-sep";
    sep.setAttribute("role", "separator");
    sep.setAttribute("aria-orientation", "vertical");
    return sep;
  }

  private setupRovingTabindexFallback(items: HTMLButtonElement[]): void {
    if (!this.host || items.length === 0) return;
    if (
      typeof HTMLElement !== "undefined" &&
      "focusGroup" in HTMLElement.prototype
    ) {
      return;
    }

    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (target instanceof HTMLButtonElement && items.includes(target)) {
        for (const b of items) {
          b.tabIndex = b === target ? 0 : -1;
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const currentIdx = items.findIndex((b) => b === document.activeElement);
      if (currentIdx === -1) return;

      const rtl =
        this.host && typeof getComputedStyle === "function"
          ? getComputedStyle(this.host).direction === "rtl"
          : false;

      let nextIdx = -1;
      if (e.key === "ArrowRight") {
        nextIdx = (currentIdx + (rtl ? -1 : 1) + items.length) % items.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx = (currentIdx + (rtl ? 1 : -1) + items.length) % items.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else if (e.key === "End") {
        nextIdx = items.length - 1;
      }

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

  private positionHost(anchorRect: DOMRect): void {
    if (!this.host) return;
    const hostRect = this.host.getBoundingClientRect();
    const toolbarWidth = this.host.offsetWidth || hostRect.width || 240;
    const toolbarHeight = this.host.offsetHeight || hostRect.height || 44;
    const pos = computeToolbarPosition({
      anchorRect,
      toolbarWidth,
      toolbarHeight,
      preferredPlacement: this.config.placement ?? "above",
      gap: this.config.offset ?? 10,
    });
    this.host.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`;
    this.host.setAttribute("data-placement", pos.placement);
  }

  private bindGlobalListeners(): void {
    if (typeof document === "undefined") return;

    const onDocPointerDown = (e: PointerEvent) => {
      if (!this.visible) return;
      if (!(this.config.dismissOnOutsideInteraction ?? true)) return;
      const target = e.target;
      if (this.containsTarget(target)) return;
      if (target instanceof Node && this.container.contains(target)) return;
      if (target instanceof Element && target.closest(".tse-handles-layer"))
        return;
      this.onOutsideDismiss();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.visible) return;
      if (e.key === "Escape") {
        if (this.noteEditing) {
          this.noteEditing = false;
          this.renderContents(this.getContext());
          if (this.currentRect) this.positionHost(this.currentRect);
        } else {
          this.onOutsideDismiss();
        }
      }
    };

    const onFullscreenChange = () => {
      this.syncMountParent();
      if (this.visible && this.currentRect) {
        this.positionHost(this.currentRect);
      }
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

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.rovingCleanup?.();
    this.rovingCleanup = null;
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.host?.remove();
    this.statusEl?.remove();
    this.host = null;
    this.statusEl = null;
  }
}
