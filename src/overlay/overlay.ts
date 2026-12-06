import {
  captureAnnotationTarget,
  createAnnotationId,
  parseSourceAttribute,
} from "../capture.js";
import type { SourceResolver } from "../capture.js";
import { copyTextToClipboard } from "../clipboard.js";
import {
  FRAME_TARGET_ATTRIBUTE,
  OVERLAY_ROOT_ATTRIBUTE,
  SOURCE_ATTRIBUTE,
} from "../constants.js";
import {
  createAnnotationCollection,
  formatAnnotationCollection,
  formatLocation,
  getPageContext,
} from "../format.js";
import { matchesHotkey } from "../hotkey.js";
import { readAgent } from "../runtime/agent.js";
import type {
  Annotation,
  AnnotationCollection,
  AnnotationTarget,
  AnnotatorOutput,
  AnnotatorPosition,
  AnnotatorTarget,
} from "../types.js";
import {
  acceptsPicks,
  initialOverlayState,
  isSessionActive,
  transition,
} from "./machine.js";
import type {
  HoverTarget,
  OverlayEvent,
  OverlayState,
  PickedTarget,
  StoredAnnotation,
  Transition,
} from "./machine.js";
import { overlayStyles } from "./styles.js";

export type OverlaySettings = {
  readonly hotkey: string;
  readonly output: AnnotatorOutput;
  readonly position: AnnotatorPosition;
  readonly target: AnnotatorTarget;
  readonly onCollect: ((payload: AnnotationCollection) => void) | undefined;
};

/** Finds the resolver for a window: its annotator agent, if it runs one. */
export type ResolverLookup = (view: Window | null) => SourceResolver | null;

export type OverlayController = {
  readonly host: HTMLElement;
  readonly state: () => OverlayState;
  readonly dispatch: (event: OverlayEvent) => Transition;
  readonly update: (settings: OverlaySettings) => void;
  readonly destroy: () => void;
};

type Rect = { top: number; left: number; width: number; height: number };

type ResolvedTarget = {
  readonly document: Document | null;
  readonly frame: HTMLIFrameElement | null;
};

// Input the page must not see while picking: the press and release around
// a click, and the gestures that open menus or select text.
const BLOCKED_INTERACTION_EVENTS = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "dblclick",
  "auxclick",
  "contextmenu",
  "touchstart",
  "touchend",
] as const;

const TOAST_DURATION_MS = 3500;

export function mountOverlay(
  hostDocument: Document,
  initialSettings: OverlaySettings,
  resolverFor: ResolverLookup
): OverlayController {
  let settings = initialSettings;
  let state = initialOverlayState;
  let target = resolveTarget(settings.target, hostDocument);
  let pickingWindow: Window | null = null;
  let frameForLoad: HTMLIFrameElement | null = null;
  let renderQueued = false;
  let destroyed = false;
  const hostWindow = hostDocument.defaultView ?? window;

  const host = hostDocument.createElement("div");
  host.setAttribute(OVERLAY_ROOT_ATTRIBUTE, "");
  const shadow = host.attachShadow({ mode: "open" });
  // A constructed sheet is not inline style, so a strict `style-src 'self'`
  // allows it where a <style> element would be blocked. The sheet must come
  // from the host document's window to be adoptable there.
  const sheet = new hostWindow.CSSStyleSheet();
  sheet.replaceSync(overlayStyles);
  shadow.adoptedStyleSheets = [sheet];
  const view = createView(hostDocument);
  shadow.append(view.root);
  (hostDocument.body ?? hostDocument.documentElement).append(host);

  const resolver = (): SourceResolver | null =>
    resolverFor(target.document?.defaultView ?? null);

  const dispatch = (event: OverlayEvent): Transition => {
    const previous = state;
    const result = transition(state, event);
    if (!result.accepted || result.state === previous) {
      return result;
    }

    state = result.state;
    // Another top-layer tool, such as the DevTools panel, may have been
    // raised since; each new session status brings the overlay back on top.
    if (previous.status !== state.status && isSessionActive(state)) {
      raise(host);
    }
    syncPickingListeners();
    render();
    if (previous.status !== "collecting" && state.status === "collecting") {
      void collect(state.annotations);
    }
    return result;
  };

  const collect = async (annotations: readonly StoredAnnotation[]) => {
    const payload = createAnnotationCollection(
      stripAnnotations(annotations),
      getPageContext(target.document)
    );
    const text = formatAnnotationCollection(payload, settings.output);

    try {
      await copyTextToClipboard(text, hostDocument);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Clipboard copy failed.";
      dispatch({ type: "FailedCollect", reason });
      view.toast("error", "Copy failed", reason, TOAST_DURATION_MS);
      return;
    }

    settings.onCollect?.(payload);
    dispatch({ type: "SucceededCollect" });
    view.toast(
      "success",
      "Annotations copied",
      `${payload.annotations.length} copied to clipboard.`,
      TOAST_DURATION_MS
    );
  };

  const render = () => {
    if (destroyed) {
      return;
    }
    host.setAttribute("data-position", settings.position);
    view.render(state, settings, {
      dispatch,
      rectOf: (element, frame) => getRect(element, frame),
      labelOf: (element) => hoverLabel(element, resolver()),
      viewport: {
        width: hostWindow.innerWidth,
        height: hostWindow.innerHeight,
      },
    });
  };

  const scheduleRender = () => {
    if (renderQueued || destroyed) {
      return;
    }
    renderQueued = true;
    hostWindow.requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  };

  const pickableElement = (event: Event): Element | null => {
    const path = event.composedPath();
    if (path.includes(host)) {
      return null;
    }

    const first = path[0] as Node | undefined;
    const activeDocument = target.document;
    if (first?.nodeType !== 1 || !activeDocument) {
      return null;
    }

    const element = first as Element;
    return element === activeDocument.body ||
      element === activeDocument.documentElement
      ? null
      : element;
  };

  const onPointerOver = (event: Event) => {
    if (event.composedPath().includes(host)) {
      return;
    }
    const element = pickableElement(event);
    const hovered = acceptsPicks(state) ? state.hovered : null;
    if (hovered?.element === element) {
      return;
    }
    dispatch({
      type: "Hovered",
      target: element ? { element, frame: target.frame } : null,
    });
  };

  const onPointerOut = (event: Event) => {
    if ((event as PointerEvent).relatedTarget === null) {
      dispatch({ type: "Hovered", target: null });
    }
  };

  const suppressInteraction = (event: Event) => {
    if (!pickableElement(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const onClick = (event: Event) => {
    const element = pickableElement(event);
    if (!element) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const mouse = event as MouseEvent;
    const picked: PickedTarget = {
      element,
      frame: target.frame,
      data: captureAnnotationTarget(element, resolver()),
    };
    dispatch({
      type: "Picked",
      target: picked,
      extend: mouse.metaKey || mouse.ctrlKey,
    });
  };

  const onFrameLeave = () => dispatch({ type: "Hovered", target: null });

  const onKeyDown = (event: Event) => {
    const keyboard = event as KeyboardEvent;
    if (matchesHotkey(keyboard, settings.hotkey)) {
      keyboard.preventDefault();
      dispatch({ type: "Toggled" });
      return;
    }

    if (keyboard.key === "Escape" && isSessionActive(state)) {
      keyboard.preventDefault();
      dispatch({ type: "PressedEscape" });
    }
  };

  // A dialog or popover the page opens lands in the top layer above the
  // overlay; raising again keeps outlines visible over it.
  const onToggle = (event: Event) => {
    if (
      isSessionActive(state) &&
      event.target !== host &&
      (event as ToggleEvent).newState === "open"
    ) {
      raise(host);
    }
  };

  const syncPickingListeners = () => {
    const wanted =
      acceptsPicks(state) && target.document
        ? target.document.defaultView
        : null;
    if (wanted === pickingWindow) {
      return;
    }

    if (pickingWindow) {
      togglePickingListeners(pickingWindow, false);
    }
    pickingWindow = wanted;
    if (pickingWindow) {
      togglePickingListeners(pickingWindow, true);
    }
  };

  const togglePickingListeners = (targetWindow: Window, on: boolean) => {
    const method = on ? "addEventListener" : "removeEventListener";
    targetWindow[method]("pointerover", onPointerOver, true);
    targetWindow[method]("pointerout", onPointerOut, true);
    targetWindow[method]("click", onClick, true);
    BLOCKED_INTERACTION_EVENTS.forEach((type) =>
      targetWindow[method](type, suppressInteraction, true)
    );
    targetWindow[method]("scroll", scheduleRender, true);
    target.frame?.[method]("pointerleave", onFrameLeave);
    if (targetWindow !== hostWindow) {
      hostWindow[method]("scroll", scheduleRender, true);
    }
    hostWindow[method]("resize", scheduleRender);
  };

  const keyTargets = () =>
    [hostDocument, target.document].filter(
      (doc, index, all): doc is Document =>
        doc !== null && all.indexOf(doc) === index
    );

  const attachDocumentListeners = () => {
    keyTargets().forEach((doc) => doc.addEventListener("keydown", onKeyDown));
    hostDocument.addEventListener("toggle", onToggle, true);
    claimFrame();
  };

  const detachDocumentListeners = () => {
    keyTargets().forEach((doc) =>
      doc.removeEventListener("keydown", onKeyDown)
    );
    hostDocument.removeEventListener("toggle", onToggle, true);
    frameForLoad?.removeEventListener("load", onFrameLoad);
    frameForLoad = null;
  };

  // A framed page that runs the annotator would show its own overlay too.
  // The frame is marked before it loads, and asked again once it has.
  const claimFrame = () => {
    const frame = target.frame;
    if (!frame) {
      return;
    }
    frame.setAttribute(FRAME_TARGET_ATTRIBUTE, "");
    suppressFrameOverlay(frame);
    if (frameForLoad !== frame) {
      frameForLoad?.removeEventListener("load", onFrameLoad);
      frame.addEventListener("load", onFrameLoad);
      frameForLoad = frame;
    }
  };

  function onFrameLoad() {
    detachDocumentListeners();
    if (pickingWindow) {
      togglePickingListeners(pickingWindow, false);
      pickingWindow = null;
    }
    target = resolveTarget(settings.target, hostDocument);
    attachDocumentListeners();
    syncPickingListeners();
    render();
  }

  attachDocumentListeners();
  render();

  return {
    host,
    state: () => state,
    dispatch,
    update: (next) => {
      const targetChanged = next.target !== settings.target;
      detachDocumentListeners();
      if (targetChanged && pickingWindow) {
        togglePickingListeners(pickingWindow, false);
        pickingWindow = null;
      }
      settings = next;
      if (targetChanged) {
        target = resolveTarget(settings.target, hostDocument);
      }
      attachDocumentListeners();
      syncPickingListeners();
      render();
    },
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      detachDocumentListeners();
      if (pickingWindow) {
        togglePickingListeners(pickingWindow, false);
        pickingWindow = null;
      }
      view.dispose();
      host.remove();
    },
  };
}

function suppressFrameOverlay(frame: HTMLIFrameElement) {
  try {
    readAgent(frame.contentWindow)?.suppressOverlay();
  } catch {
    // A cross-origin frame throws on access; it can't be annotated anyway.
  }
}

function raise(host: HTMLElement) {
  if (typeof host.showPopover !== "function") {
    return;
  }
  if (!host.hasAttribute("popover")) {
    host.setAttribute("popover", "manual");
  }
  try {
    if (host.matches(":popover-open")) {
      host.hidePopover();
    }
    host.showPopover();
  } catch {
    // Without top-layer support the fixed overlay still sits at the top z-index.
  }
}

function resolveTarget(
  target: AnnotatorTarget,
  hostDocument: Document
): ResolvedTarget {
  const frameConstructor = hostDocument.defaultView?.HTMLIFrameElement;
  if (frameConstructor && target instanceof frameConstructor) {
    const frameDocument = contentDocumentOf(target);
    if (!frameDocument) {
      console.warn(
        "@mikuexe/annotator-effect: the target iframe must be same-origin; its contentDocument is not accessible."
      );
    }
    return { document: frameDocument, frame: target };
  }

  if (target && "documentElement" in target) {
    return { document: target, frame: null };
  }

  return { document: hostDocument, frame: null };
}

function contentDocumentOf(frame: HTMLIFrameElement): Document | null {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
}

function getRect(element: Element, frame: HTMLIFrameElement | null): Rect {
  const rect = element.getBoundingClientRect();
  const frameRect = frame?.getBoundingClientRect();

  return {
    top: rect.top + (frameRect?.top ?? 0),
    left: rect.left + (frameRect?.left ?? 0),
    width: rect.width,
    height: rect.height,
  };
}

function stripAnnotations(
  annotations: readonly StoredAnnotation[]
): Annotation[] {
  return annotations.map((annotation) => ({
    id: annotation.id,
    note: annotation.note,
    targets: annotation.targets.map((entry) => entry.data),
  }));
}

function hoverLabel(element: Element, resolver: SourceResolver | null): string {
  let owner: string | undefined;
  try {
    owner = resolver?.ownerOf(element)?.component;
  } catch {
    owner = undefined;
  }
  const site = parseSourceAttribute(element.getAttribute(SOURCE_ATTRIBUTE));
  const where = site ? formatLocation(site) : "";
  const name = owner ?? element.tagName.toLowerCase();
  return where ? `${name} · ${where}` : name;
}

export function summarizeTarget(target: AnnotationTarget | undefined): string {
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

// ---------------------------------------------------------------------------
// view
// ---------------------------------------------------------------------------

type RenderContext = {
  readonly dispatch: (event: OverlayEvent) => Transition;
  readonly rectOf: (element: Element, frame: HTMLIFrameElement | null) => Rect;
  readonly labelOf: (element: Element) => string;
  readonly viewport: { readonly width: number; readonly height: number };
};

type View = {
  readonly root: HTMLElement;
  readonly render: (
    state: OverlayState,
    settings: OverlaySettings,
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

function createView(doc: Document): View {
  const make = <K extends keyof HTMLElementTagNameMap>(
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

  const root = make("div", { attrs: { "aria-live": "polite" } });
  const boxes = make("div");
  const pins = make("div");
  const preview = make("div");
  const popover = make("div");
  const panel = make("div");
  const toastRegion = make("div");
  const launcher = make("button", {
    className: "launcher",
    attrs: { type: "button", "data-annotator": "launcher" },
  });
  root.append(boxes, pins, preview, popover, panel, launcher, toastRegion);

  let dispatchRef: RenderContext["dispatch"] = () => {
    throw new OverlayNotReadyError();
  };
  launcher.addEventListener("click", () => dispatchRef({ type: "Toggled" }));

  const pinNodes = new Map<string, HTMLButtonElement>();
  let previewKey: unknown = null;
  let panelKey: readonly unknown[] = [];
  let draftCache:
    | {
        targets: readonly PickedTarget[];
        editingId: string | null;
        dialog: HTMLDialogElement;
        textarea: HTMLTextAreaElement;
        notice: HTMLElement;
      }
    | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const renderBoxes = (state: OverlayState, context: RenderContext) => {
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
      const node = box(rect, "hover");
      node.append(
        make("span", {
          className: "box-label",
          text: context.labelOf(hovered.element),
          attrs: rect.top < 22 ? { "data-below": "" } : {},
        })
      );
      nodes.push(node);
    }
    boxes.replaceChildren(...nodes);
  };

  const box = (rect: Rect, kind: "hover" | "selected") => {
    const node = make("div", {
      className: "box",
      attrs: { "data-kind": kind },
    });
    placeAt(node, rect.top, rect.left);
    node.style.width = `${rect.width}px`;
    node.style.height = `${rect.height}px`;
    return node;
  };

  const renderPins = (state: OverlayState, context: RenderContext) => {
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
          const pin = pinNodes.get(key) ?? createPin(annotation.id);
          pinNodes.set(key, pin);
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
          if (pin.parentNode !== pins) {
            pins.append(pin);
          }
        });
      });
    }
    for (const [key, pin] of pinNodes) {
      if (!seen.has(key)) {
        pin.remove();
        pinNodes.delete(key);
      }
    }
  };

  const createPin = (annotationId: string) => {
    const show = () =>
      dispatchRef({ type: "PreviewedAnnotation", id: annotationId });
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

  const renderPreview = (state: OverlayState, context: RenderContext) => {
    const annotation =
      state.status === "picking" && state.previewId !== null
        ? state.annotations.find((entry) => entry.id === state.previewId)
        : undefined;
    if (!annotation || state.status !== "picking") {
      previewKey = null;
      preview.replaceChildren();
      return;
    }

    const index = state.annotations.indexOf(annotation) + 1;
    const first = annotation.targets[0];
    const rect = first
      ? context.rectOf(first.element, first.frame)
      : { top: 8, left: 8, width: 0, height: 0 };
    const top = Math.max(
      8,
      Math.min(context.viewport.height - 120, rect.top + rect.height + 8)
    );
    const left = Math.min(context.viewport.width - 268, Math.max(8, rect.left));

    // The preview container only ever holds the dialog built below.
    const open = preview.firstElementChild as HTMLDialogElement | null;
    if (previewKey === annotation && open) {
      placeAt(open, top, left);
      return;
    }
    previewKey = annotation;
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
        on: { click: () => dispatchRef(event) },
      });

    const dialog = make(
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
    placeAt(dialog, top, left);
    preview.replaceChildren(dialog);
  };

  const renderPopover = (state: OverlayState, context: RenderContext) => {
    if (state.status !== "drafting") {
      draftCache = undefined;
      popover.replaceChildren();
      return;
    }

    const { draft } = state;
    const last = draft.targets[draft.targets.length - 1];
    const rect = last
      ? context.rectOf(last.element, last.frame)
      : { top: 8, left: 8, width: 0, height: 0 };
    const top = Math.max(
      8,
      Math.min(context.viewport.height - 260, rect.top + rect.height + 8)
    );
    const left = Math.min(context.viewport.width - 340, Math.max(8, rect.left));

    if (
      draftCache?.targets === draft.targets &&
      draftCache.editingId === draft.editingId
    ) {
      placeAt(draftCache.dialog, top, left);
      if (draftCache.textarea.value !== draft.note) {
        draftCache.textarea.value = draft.note;
      }
      draftCache.notice.textContent = state.notice ?? "";
      return;
    }

    const textarea = make("textarea", {
      attrs: {
        rows: "4",
        placeholder: "What should change here?",
        "aria-label": "Annotation note",
      },
      on: {
        input: (event) =>
          dispatchRef({
            type: "EditedNote",
            note: (event.target as HTMLTextAreaElement).value,
          }),
      },
    });
    textarea.value = draft.note;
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
      make(
        "div",
        { className: "actions" },
        make("button", {
          className: "secondary",
          text: "Cancel",
          attrs: { type: "button" },
          on: { click: () => dispatchRef({ type: "CancelledDraft" }) },
        }),
        make("button", {
          className: "primary",
          text: draft.editingId ? "Update note" : "Save note",
          attrs: { type: "button", "data-annotator": "save" },
          on: {
            click: () =>
              dispatchRef({ type: "SavedDraft", id: createAnnotationId() }),
          },
        })
      ),
      notice
    );
    placeAt(dialog, top, left);
    popover.replaceChildren(dialog);
    draftCache = {
      targets: draft.targets,
      editingId: draft.editingId,
      dialog,
      textarea,
      notice,
    };
    textarea.focus();
  };

  const renderPanel = (state: OverlayState) => {
    const key = isSessionActive(state)
      ? [state.status, state.annotations, state.notice]
      : [state.status];
    if (
      key.length === panelKey.length &&
      key.every((part, i) => part === panelKey[i])
    ) {
      return;
    }
    panelKey = key;

    if (!isSessionActive(state)) {
      panel.replaceChildren();
      return;
    }

    const collecting = state.status === "collecting";
    const drafting = state.status === "drafting";
    const list = state.annotations.length
      ? make(
          "ol",
          { className: "list" },
          ...state.annotations.map((annotation, index) =>
            make(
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
                      dispatchRef({
                        type: "StartedLinking",
                        id: annotation.id,
                      }),
                  },
                }),
                make("button", {
                  className: "danger icon",
                  text: "🗑",
                  attrs: {
                    type: "button",
                    "aria-label": `Delete annotation ${index + 1}`,
                    title: `Delete annotation ${index + 1}`,
                  },
                  on: {
                    click: () =>
                      dispatchRef({
                        type: "DeletedAnnotation",
                        id: annotation.id,
                      }),
                  },
                })
              )
            )
          )
        )
      : make("p", {
          className: "empty",
          text: "Hover an element, click it, then add a note.",
        });

    const collect = make("button", {
      className: "collect",
      text: collecting ? "Copying…" : "Collect",
      attrs: {
        type: "button",
        "data-annotator": "collect",
        ...(drafting ? { title: "Save or cancel the open note first." } : {}),
      },
      on: { click: () => dispatchRef({ type: "RequestedCollect" }) },
    });
    collect.disabled = collecting || drafting || state.annotations.length === 0;

    panel.replaceChildren(
      make(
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
            text: String(state.annotations.length),
          })
        ),
        state.status === "linking" &&
          make("p", {
            className: "mode",
            text: "Click another element to link it to this annotation.",
          }),
        list,
        make(
          "div",
          { className: "footer" },
          make("button", {
            className: "cancel",
            text: "Cancel",
            attrs: { type: "button" },
            on: { click: () => dispatchRef({ type: "Cancelled" }) },
          }),
          collect
        ),
        state.notice !== null &&
          make("div", { className: "notice", text: state.notice })
      )
    );
  };

  return {
    root,
    render: (state, settings, context) => {
      dispatchRef = context.dispatch;
      const active = isSessionActive(state);
      launcher.textContent = active ? "Annotating" : "Annotate";
      launcher.setAttribute("aria-pressed", String(active));
      launcher.title = `Toggle annotator (${settings.hotkey})`;
      renderBoxes(state, context);
      renderPins(state, context);
      renderPreview(state, context);
      renderPopover(state, context);
      renderPanel(state);
    },
    toast: (tone, title, description, durationMs) => {
      clearTimeout(toastTimer);
      toastRegion.replaceChildren(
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
      toastTimer = setTimeout(() => toastRegion.replaceChildren(), durationMs);
    },
    dispose: () => clearTimeout(toastTimer),
  };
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

export class OverlayNotReadyError extends Error {
  override readonly name = "OverlayNotReadyError";
  constructor() {
    super("The overlay received an event before its first render.");
  }
}
