import { createAnnotationId } from "../capture.js";
import { formatLocation } from "../format.js";
import type { AnnotationTarget } from "../types.js";
import { isSessionActive } from "./machine.js";
import type {
  Draft,
  HoverTarget,
  OverlayEvent,
  OverlayState,
  PickedTarget,
  StoredAnnotation,
  Transition,
} from "./machine.js";

export type Rect = {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

export type RenderContext = {
  readonly dispatch: (event: OverlayEvent) => Transition;
  readonly rectOf: (element: Element, frame: HTMLIFrameElement | null) => Rect;
  readonly labelOf: (element: Element) => string;
  readonly viewport: { readonly width: number; readonly height: number };
};

export type View = {
  readonly root: HTMLElement;
  readonly render: (
    state: OverlayState,
    hotkey: string,
    context: RenderContext
  ) => void;
  readonly toast: (
    tone: "success" | "error",
    title: string,
    description: string,
    durationMs: number
  ) => void;
  readonly dispose: () => void;
};

type ElementOptions = {
  readonly className?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly on?: Readonly<Record<string, (event: Event) => void>>;
};

type MakeElement = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: ElementOptions,
  ...children: (Node | null | false)[]
) => HTMLElementTagNameMap[K];

/** Late-bound dispatch, because each render supplies its own context. */
type DispatchRef = { current: (event: OverlayEvent) => Transition };

function createElementFactory(doc: Document): MakeElement {
  return <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    options: ElementOptions = {},
    ...children: (Node | null | false)[]
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (options.className) {
      node.className = options.className;
    }
    if (options.text !== undefined) {
      node.textContent = options.text;
    }
    for (const [name, value] of Object.entries(options.attrs ?? {})) {
      node.setAttribute(name, value);
    }
    for (const [type, listener] of Object.entries(options.on ?? {})) {
      node.addEventListener(type, listener);
    }
    for (const child of children) {
      if (child) {
        node.append(child);
      }
    }
    return node;
  };
}

export function createView(doc: Document): View {
  const make = createElementFactory(doc);
  const dispatchRef: DispatchRef = {
    current: () => {
      throw new OverlayNotReadyError();
    },
  };
  const boxes = createBoxes(make);
  const pins = createPins(make, dispatchRef);
  const preview = createPreview(make, dispatchRef);
  const popover = createPopover(make, dispatchRef);
  const panel = createPanel(make, dispatchRef);
  const toasts = createToasts(make);
  const root = make("div", { attrs: { "aria-live": "polite" } });
  const launcher = make("button", {
    className: "launcher",
    attrs: { type: "button", "data-annotator": "launcher" },
  });
  launcher.addEventListener("click", () =>
    dispatchRef.current({ type: "Toggled" })
  );
  root.append(
    boxes.node,
    pins.node,
    preview.node,
    popover.node,
    panel.node,
    launcher,
    toasts.node
  );

  return {
    root,
    render: (state, hotkey, context) => {
      dispatchRef.current = context.dispatch;
      const active = isSessionActive(state);
      launcher.textContent = active ? "Annotating" : "Annotate";
      launcher.setAttribute("aria-pressed", String(active));
      launcher.title = `Toggle annotator (${hotkey})`;
      boxes.render(state, context);
      pins.render(state, context);
      preview.render(state, context);
      popover.render(state, context);
      panel.render(state);
    },
    toast: toasts.toast,
    dispose: toasts.dispose,
  };
}

function createBoxes(make: MakeElement) {
  const node = make("div");

  const box = (rect: Rect, kind: "hover" | "selected") => {
    const element = make("div", {
      className: "box",
      attrs: { "data-kind": kind },
    });
    placeAt(element, rect.top, rect.left);
    element.style.width = `${rect.width}px`;
    element.style.height = `${rect.height}px`;
    return element;
  };

  const render = (state: OverlayState, context: RenderContext) => {
    const nodes: HTMLElement[] = [];
    if (state.status === "drafting") {
      for (const entry of state.draft.targets) {
        if (entry.element.isConnected) {
          nodes.push(
            box(context.rectOf(entry.element, entry.frame), "selected")
          );
        }
      }
    }
    if ("hovered" in state && state.hovered?.element.isConnected) {
      const hovered: HoverTarget = state.hovered;
      const rect = context.rectOf(hovered.element, hovered.frame);
      const element = box(rect, "hover");
      element.append(
        make("span", {
          className: "box-label",
          text: context.labelOf(hovered.element),
          attrs: rect.top < 22 ? { "data-below": "" } : {},
        })
      );
      nodes.push(element);
    }
    node.replaceChildren(...nodes);
  };

  return { node, render };
}

function createPins(make: MakeElement, dispatchRef: DispatchRef) {
  const node = make("div");
  const pins = new Map<string, HTMLButtonElement>();

  const createPin = (annotationId: string) => {
    const show = () =>
      dispatchRef.current({ type: "PreviewedAnnotation", id: annotationId });
    return make("button", {
      className: "pin",
      attrs: {
        type: "button",
        "aria-haspopup": "dialog",
        "data-annotator": "pin",
      },
      on: { click: show, focus: show, mouseover: show },
    });
  };

  const render = (state: OverlayState, context: RenderContext) => {
    const seen = new Set<string>();
    if (isSessionActive(state)) {
      state.annotations.forEach((annotation, index) => {
        annotation.targets.forEach((entry, targetIndex) => {
          if (!entry.element.isConnected) {
            return;
          }
          const key = `${annotation.id}:${targetIndex}`;
          seen.add(key);
          const rect = context.rectOf(entry.element, entry.frame);
          const pin = pins.get(key) ?? createPin(annotation.id);
          pins.set(key, pin);
          pin.textContent = String(index + 1);
          pin.title = annotation.note;
          pin.setAttribute("aria-label", `Show annotation ${index + 1}`);
          pin.setAttribute(
            "aria-expanded",
            String(
              state.status === "picking" && state.previewId === annotation.id
            )
          );
          pin.style.top = `${Math.max(8, rect.top - 10)}px`;
          pin.style.left = `${Math.max(8, rect.left - 10)}px`;
          if (pin.parentNode !== node) {
            node.append(pin);
          }
        });
      });
    }
    for (const [key, pin] of pins) {
      if (!seen.has(key)) {
        pin.remove();
        pins.delete(key);
      }
    }
  };

  return { node, render };
}

function createPreview(make: MakeElement, dispatchRef: DispatchRef) {
  const node = make("div");
  let cachedKey: unknown = null;

  const render = (state: OverlayState, context: RenderContext) => {
    const annotation =
      state.status === "picking" && state.previewId !== null
        ? state.annotations.find((entry) => entry.id === state.previewId)
        : undefined;
    if (!annotation || state.status !== "picking") {
      cachedKey = null;
      node.replaceChildren();
      return;
    }

    const index = state.annotations.indexOf(annotation) + 1;
    const { top, left } = previewPlacement(annotation, context);
    // The preview container only ever holds the dialog built below.
    const open = node.firstElementChild as HTMLDialogElement | null;
    if (cachedKey === annotation && open) {
      placeAt(open, top, left);
      return;
    }
    cachedKey = annotation;
    const dialog = previewDialog(make, dispatchRef, annotation, index);
    placeAt(dialog, top, left);
    node.replaceChildren(dialog);
  };

  return { node, render };
}

// Both popovers sit under their anchor and stay inside the viewport, so each
// one passes the space its own dialog needs.
function placeNearRect(
  rect: { top: number; left: number; width: number; height: number },
  viewport: { width: number; height: number },
  dialog: { height: number; width: number }
): { top: number; left: number } {
  return {
    top: Math.max(
      8,
      Math.min(viewport.height - dialog.height, rect.top + rect.height + 8)
    ),
    left: Math.min(viewport.width - dialog.width, Math.max(8, rect.left)),
  };
}

function previewPlacement(
  annotation: StoredAnnotation,
  context: RenderContext
): { top: number; left: number } {
  const first = annotation.targets[0];
  const rect = first
    ? context.rectOf(first.element, first.frame)
    : { top: 8, left: 8, width: 0, height: 0 };
  return placeNearRect(rect, context.viewport, { height: 120, width: 268 });
}

function previewDialog(
  make: MakeElement,
  dispatchRef: DispatchRef,
  annotation: StoredAnnotation,
  index: number
) {
  const iconButton = (
    label: string,
    glyph: string,
    className: string,
    event: OverlayEvent
  ) =>
    make("button", {
      className: `${className} icon`,
      text: glyph,
      attrs: { type: "button", "aria-label": label, title: label },
      on: { click: () => dispatchRef.current(event) },
    });

  return make(
    "dialog",
    {
      className: "preview",
      attrs: {
        open: "",
        "aria-label": `Annotation ${index}`,
        "data-annotator": "preview",
      },
    },
    make(
      "div",
      { className: "preview-header" },
      make("div", {
        className: "preview-title",
        text: `Annotation ${index}`,
      }),
      make(
        "div",
        { className: "preview-actions" },
        iconButton(`Close annotation ${index}`, "×", "secondary", {
          type: "ClosedPreview",
        }),
        iconButton(`Edit annotation ${index}`, "✎", "secondary", {
          type: "EditedAnnotation",
          id: annotation.id,
        }),
        iconButton(`Delete annotation ${index}`, "🗑", "danger", {
          type: "DeletedAnnotation",
          id: annotation.id,
        })
      )
    ),
    make("div", { className: "note", text: annotation.note }),
    make("div", {
      className: "meta",
      text: summarizeAnnotation(annotation),
    })
  );
}

function createPopover(make: MakeElement, dispatchRef: DispatchRef) {
  const node = make("div");
  let cached:
    | {
        targets: readonly PickedTarget[];
        editingId: string | null;
        dialog: HTMLDialogElement;
        textarea: HTMLTextAreaElement;
        notice: HTMLElement;
      }
    | undefined;

  const render = (state: OverlayState, context: RenderContext) => {
    if (state.status !== "drafting") {
      cached = undefined;
      node.replaceChildren();
      return;
    }

    const { draft } = state;
    const { top, left } = draftPlacement(draft.targets, context);
    if (
      cached?.targets === draft.targets &&
      cached.editingId === draft.editingId
    ) {
      placeAt(cached.dialog, top, left);
      if (cached.textarea.value !== draft.note) {
        cached.textarea.value = draft.note;
      }
      cached.notice.textContent = state.notice ?? "";
      return;
    }

    const dialog = draftDialog(make, dispatchRef, state);
    placeAt(dialog.parts.dialog, top, left);
    node.replaceChildren(dialog.parts.dialog);
    cached = {
      targets: draft.targets,
      editingId: draft.editingId,
      ...dialog.parts,
    };
    dialog.parts.textarea.focus();
  };

  return { node, render };
}

function draftPlacement(
  targets: readonly PickedTarget[],
  context: RenderContext
): { top: number; left: number } {
  const last = targets[targets.length - 1];
  const rect = last
    ? context.rectOf(last.element, last.frame)
    : { top: 8, left: 8, width: 0, height: 0 };
  return placeNearRect(rect, context.viewport, { height: 260, width: 340 });
}

function draftTextarea(
  make: MakeElement,
  dispatchRef: DispatchRef,
  draft: Draft
): HTMLTextAreaElement {
  const textarea = make("textarea", {
    attrs: {
      rows: "4",
      placeholder: "What should change here?",
      "aria-label": "Annotation note",
    },
    on: {
      input: (event) =>
        dispatchRef.current({
          type: "EditedNote",
          note: (event.target as HTMLTextAreaElement).value,
        }),
    },
  });
  textarea.value = draft.note;
  return textarea;
}

function draftActions(
  make: MakeElement,
  dispatchRef: DispatchRef,
  draft: Draft
): HTMLElement {
  return make(
    "div",
    { className: "actions" },
    make("button", {
      className: "secondary",
      text: "Cancel",
      attrs: { type: "button" },
      on: { click: () => dispatchRef.current({ type: "CancelledDraft" }) },
    }),
    make("button", {
      className: "primary",
      text: draft.editingId ? "Update note" : "Save note",
      attrs: { type: "button", "data-annotator": "save" },
      on: {
        click: () =>
          dispatchRef.current({
            type: "SavedDraft",
            id: createAnnotationId(),
          }),
      },
    })
  );
}

function draftDialog(
  make: MakeElement,
  dispatchRef: DispatchRef,
  state: Extract<OverlayState, { status: "drafting" }>
) {
  const { draft } = state;
  const textarea = draftTextarea(make, dispatchRef, draft);
  const notice = make("div", {
    className: "notice",
    text: state.notice ?? "",
  });
  const dialog = make(
    "dialog",
    {
      className: "popover",
      attrs: {
        open: "",
        "aria-label": "Add source annotation",
        "data-annotator": "draft",
      },
    },
    make("div", { className: "popover-title", text: "Annotation" }),
    make("div", {
      className: "meta",
      text: summarizeDraft(draft.targets),
    }),
    textarea,
    draftActions(make, dispatchRef, draft),
    notice
  );
  return { parts: { dialog, textarea, notice } };
}

function createPanel(make: MakeElement, dispatchRef: DispatchRef) {
  const node = make("div");
  let cachedKey: readonly unknown[] = [];

  const render = (state: OverlayState) => {
    const key = isSessionActive(state)
      ? [state.status, state.annotations, state.notice]
      : [state.status];
    if (
      key.length === cachedKey.length &&
      key.every((part, i) => part === cachedKey[i])
    ) {
      return;
    }
    cachedKey = key;

    if (!isSessionActive(state)) {
      node.replaceChildren();
      return;
    }
    node.replaceChildren(panelSection(make, dispatchRef, state));
  };

  return { node, render };
}

type ActiveState = Exclude<OverlayState, { status: "idle" }>;

function panelSection(
  make: MakeElement,
  dispatchRef: DispatchRef,
  state: ActiveState
) {
  const collecting = state.status === "collecting";
  const drafting = state.status === "drafting";
  return make(
    "section",
    {
      className: "panel",
      attrs: {
        "aria-label": "Collected annotations",
        "data-annotator": "panel",
      },
    },
    make(
      "div",
      { className: "panel-header" },
      make("strong", { text: "Annotations" }),
      make("span", {
        className: "badge",
        text: String(annotationsOf(state).length),
      })
    ),
    state.status === "linking" &&
      make("p", {
        className: "mode",
        text: "Click another element to link it to this annotation.",
      }),
    panelList(make, dispatchRef, state),
    make(
      "div",
      { className: "footer" },
      make("button", {
        className: "cancel",
        text: "Cancel",
        attrs: { type: "button" },
        on: { click: () => dispatchRef.current({ type: "Cancelled" }) },
      }),
      collectButton(make, dispatchRef, state, collecting, drafting)
    ),
    state.notice !== null &&
      make("div", { className: "notice", text: state.notice })
  );
}

function annotationsOf(state: OverlayState): readonly StoredAnnotation[] {
  return "annotations" in state ? state.annotations : [];
}

function collectButton(
  make: MakeElement,
  dispatchRef: DispatchRef,
  state: OverlayState,
  collecting: boolean,
  drafting: boolean
) {
  const collect = make("button", {
    className: "collect",
    text: collecting ? "Copying…" : "Collect",
    attrs: {
      type: "button",
      "data-annotator": "collect",
      ...(drafting ? { title: "Save or cancel the open note first." } : {}),
    },
    on: { click: () => dispatchRef.current({ type: "RequestedCollect" }) },
  });
  collect.disabled =
    collecting || drafting || annotationsOf(state).length === 0;
  return collect;
}

function panelList(
  make: MakeElement,
  dispatchRef: DispatchRef,
  state: OverlayState
) {
  const annotations = annotationsOf(state);
  if (!annotations.length) {
    return make("p", {
      className: "empty",
      text: "Hover an element, click it, then add a note.",
    });
  }
  return make(
    "ol",
    { className: "list" },
    ...annotations.map((annotation, index) =>
      annotationItem(make, dispatchRef, annotation, index)
    )
  );
}

function annotationItem(
  make: MakeElement,
  dispatchRef: DispatchRef,
  annotation: StoredAnnotation,
  index: number
) {
  const label = `Delete annotation ${index + 1}`;
  return make(
    "li",
    { className: "item" },
    make(
      "div",
      { className: "item-content" },
      make("div", { className: "note", text: annotation.note }),
      make("div", {
        className: "meta",
        text: summarizeAnnotation(annotation),
      })
    ),
    make(
      "div",
      { className: "item-actions" },
      make("button", {
        className: "link",
        text: "Link element",
        attrs: { type: "button" },
        on: {
          click: () =>
            dispatchRef.current({ type: "StartedLinking", id: annotation.id }),
        },
      }),
      make("button", {
        className: "danger icon",
        text: "🗑",
        attrs: {
          type: "button",
          "aria-label": label,
          title: label,
        },
        on: {
          click: () =>
            dispatchRef.current({
              type: "DeletedAnnotation",
              id: annotation.id,
            }),
        },
      })
    )
  );
}

function createToasts(make: MakeElement) {
  const node = make("div");
  let timer: ReturnType<typeof setTimeout> | undefined;

  const toast = (
    tone: "success" | "error",
    title: string,
    description: string,
    durationMs: number
  ) => {
    clearTimeout(timer);
    node.replaceChildren(
      make(
        "div",
        {
          className: "toast",
          attrs: {
            role: "status",
            "data-tone": tone,
            "data-annotator": "toast",
          },
        },
        make("div", { className: "toast-title", text: title }),
        make("div", { className: "toast-description", text: description })
      )
    );
    timer = setTimeout(() => node.replaceChildren(), durationMs);
  };

  return { node, toast, dispose: () => clearTimeout(timer) };
}

/**
 * Positions an overlay node through CSSOM. A strict `style-src` blocks a
 * `style` attribute set from a string, but not CSSOM writes.
 */
function placeAt(node: HTMLElement, top: number, left: number) {
  node.style.setProperty("top", `${top}px`);
  node.style.setProperty("left", `${left}px`);
}

function summarizeAnnotation(annotation: StoredAnnotation): string {
  const first = summarizeTarget(annotation.targets[0]?.data);
  return annotation.targets.length > 1
    ? `${first} · ${annotation.targets.length} linked elements`
    : first;
}

function summarizeDraft(targets: readonly PickedTarget[]): string {
  if (targets.length === 1) {
    return summarizeTarget(targets[0]?.data);
  }
  return `${targets.length} elements selected`;
}

function summarizeTarget(target: AnnotationTarget | undefined): string {
  if (!target) {
    return "Source unavailable";
  }

  const location = target.source ? formatLocation(target.source) : "";
  const path = target.componentPath.join(" › ");
  if (!location) {
    return path
      ? `${path} · source unavailable`
      : `${target.element.selector} · source unavailable`;
  }

  return path ? `${location} · ${path}` : location;
}

class OverlayNotReadyError extends Error {
  override readonly name = "OverlayNotReadyError";
  constructor() {
    super("The overlay received an event before its first render.");
  }
}
