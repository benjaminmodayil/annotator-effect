import { captureAnnotationTarget, parseSourceAttribute } from "../capture.js";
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
  OverlayEvent,
  OverlayState,
  PickedTarget,
  StoredAnnotation,
  Transition,
} from "./machine.js";
import { overlayStyles } from "./styles.js";
import { createView } from "./view.js";
import type { Rect } from "./view.js";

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
    view.render(state, settings.hotkey, {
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
