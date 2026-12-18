import { copyTextToClipboard } from "../clipboard.js";
import {
  createAnnotationCollection,
  formatAnnotationCollection,
  getPageContext,
} from "../format.js";
import { initialOverlayState, isSessionActive, transition } from "./machine.js";
import type {
  OverlayEvent,
  OverlayState,
  StoredAnnotation,
  Transition,
} from "./machine.js";
import type { OverlayContext, OverlayLoop, PickingRef } from "./session.js";
import { notReady } from "./session.js";
import { getRect, hoverLabel, raise, stripAnnotations } from "./target.js";

const TOAST_DURATION_MS = 3500;

/** The parts that call each other while an event is handled. */
type LoopParts = {
  dispatch: (event: OverlayEvent) => Transition;
  collect: (annotations: readonly StoredAnnotation[]) => Promise<void>;
};

type DispatcherDeps = {
  readonly collect: LoopParts["collect"];
  readonly picking: PickingRef;
  readonly render: () => void;
  readonly read: () => OverlayState;
  readonly store: (state: OverlayState) => void;
};

export function createLoop(
  context: OverlayContext,
  picking: PickingRef
): OverlayLoop {
  let state = initialOverlayState;
  let destroyed = false;
  const read = () => state;
  const store = (next: OverlayState) => {
    state = next;
  };
  const parts: LoopParts = { dispatch: notReady, collect: notReady };
  const renderer = createRenderer(context, parts, read, () => destroyed);
  parts.collect = createCollector(context, parts);
  parts.dispatch = createDispatcher(context, {
    collect: parts.collect,
    picking,
    render: renderer.render,
    read,
    store,
  });

  return {
    state: read,
    dispatch: parts.dispatch,
    render: renderer.render,
    scheduleRender: renderer.scheduleRender,
    stop: () => {
      const first = !destroyed;
      destroyed = true;
      return first;
    },
  };
}

/** Applies an event and carries the effects it asks for. */
function createDispatcher(
  context: OverlayContext,
  deps: DispatcherDeps
): LoopParts["dispatch"] {
  return (event) => {
    const previous = deps.read();
    const result = transition(previous, event);
    if (![result.accepted, result.state !== previous].every(Boolean)) {
      return result;
    }

    deps.store(result.state);
    // Another top-layer tool, such as the DevTools panel, may have been
    // raised since; each new session status brings the overlay back on top.
    if (
      [
        previous.status !== result.state.status,
        isSessionActive(result.state),
      ].every(Boolean)
    ) {
      raise(context.host);
    }
    deps.picking.current.sync(result.state);
    deps.render();
    if (
      [
        previous.status !== "collecting",
        result.state.status === "collecting",
      ].every(Boolean)
    ) {
      void deps.collect(
        (result.state as Extract<OverlayState, { status: "collecting" }>)
          .annotations
      );
    }
    return result;
  };
}

/** Copies the collection, then reports the result to the view and the state. */
function createCollector(
  context: OverlayContext,
  parts: LoopParts
): LoopParts["collect"] {
  return async (annotations) => {
    const payload = createAnnotationCollection(
      stripAnnotations(annotations),
      getPageContext(context.target().document)
    );
    const text = formatAnnotationCollection(payload, context.settings().output);

    try {
      await copyTextToClipboard(text, context.hostDocument);
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Clipboard copy failed.";
      parts.dispatch({ type: "FailedCollect", reason });
      context.view.toast("error", "Copy failed", reason, TOAST_DURATION_MS);
      return;
    }

    context.settings().onCollect?.(payload);
    parts.dispatch({ type: "SucceededCollect" });
    context.view.toast(
      "success",
      "Annotations copied",
      `${payload.annotations.length} copied to clipboard.`,
      TOAST_DURATION_MS
    );
  };
}

/** Draws the current state, and coalesces the redraws a burst of events asks for. */
function createRenderer(
  context: OverlayContext,
  parts: LoopParts,
  read: () => OverlayState,
  isDestroyed: () => boolean
) {
  let renderQueued = false;

  const render = () => {
    if (isDestroyed()) {
      return;
    }
    const settings = context.settings();
    context.host.setAttribute("data-position", settings.position);
    context.view.render(read(), settings.hotkey, {
      dispatch: parts.dispatch,
      rectOf: (element, frame) => getRect(element, frame),
      labelOf: (element) => hoverLabel(element, context.resolver()),
      viewport: {
        width: context.hostWindow.innerWidth,
        height: context.hostWindow.innerHeight,
      },
    });
  };

  const scheduleRender = () => {
    if ([renderQueued, isDestroyed()].some(Boolean)) {
      return;
    }
    renderQueued = true;
    context.hostWindow.requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  };

  return { render, scheduleRender };
}
