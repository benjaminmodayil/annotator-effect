import { captureAnnotationTarget } from "../capture.js";
import { acceptsPicks } from "./machine.js";
import type { OverlayState, PickedTarget } from "./machine.js";
import type { OverlayContext, OverlayLoop, Picking } from "./session.js";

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

export function createPicking(
  context: OverlayContext,
  loop: OverlayLoop
): Picking {
  const pickable = createPickable(context);
  const handlers = createPointerHandlers(context, loop, pickable);
  let pickingWindow: Window | null = null;

  const setPicking = (targetWindow: Window, on: boolean) => {
    const method = on ? "addEventListener" : "removeEventListener";
    targetWindow[method]("pointerover", handlers.onPointerOver, true);
    targetWindow[method]("pointerout", handlers.onPointerOut, true);
    targetWindow[method]("click", handlers.onClick, true);
    BLOCKED_INTERACTION_EVENTS.forEach((type) =>
      targetWindow[method](type, handlers.suppressInteraction, true)
    );
    targetWindow[method]("scroll", loop.scheduleRender, true);
    context.target().frame?.[method]("pointerleave", handlers.onFrameLeave);
    if (targetWindow !== context.hostWindow) {
      context.hostWindow[method]("scroll", loop.scheduleRender, true);
    }
    context.hostWindow[method]("resize", loop.scheduleRender);
  };

  const stop = () => {
    if (pickingWindow) {
      setPicking(pickingWindow, false);
      pickingWindow = null;
    }
  };

  const sync = (state: OverlayState) => {
    const { document } = context.target();
    const wanted =
      acceptsPicks(state) && document ? document.defaultView : null;
    if (wanted === pickingWindow) {
      return;
    }

    stop();
    pickingWindow = wanted;
    if (pickingWindow) {
      setPicking(pickingWindow, true);
    }
  };

  return { stop, sync };
}

/** The element under the pointer, or `null` for the overlay and the page frame. */
function createPickable(
  context: OverlayContext
): (event: Event) => Element | null {
  return (event) => {
    const path = event.composedPath();
    if (path.includes(context.host)) {
      return null;
    }

    const first = path[0] as Node | undefined;
    if (first?.nodeType !== 1) {
      return null;
    }
    const activeDocument = context.target().document;
    if (!activeDocument) {
      return null;
    }

    const element = first as Element;
    return [
      element === activeDocument.body,
      element === activeDocument.documentElement,
    ].some(Boolean)
      ? null
      : element;
  };
}

function createPointerHandlers(
  context: OverlayContext,
  loop: OverlayLoop,
  pickable: (event: Event) => Element | null
) {
  const onPointerOver = (event: Event) => {
    if (event.composedPath().includes(context.host)) {
      return;
    }
    const element = pickable(event);
    const state = loop.state();
    const hoveredElement = acceptsPicks(state)
      ? state.hovered?.element
      : undefined;
    if (hoveredElement === (element ?? undefined)) {
      return;
    }
    loop.dispatch({
      type: "Hovered",
      target: element ? { element, frame: context.target().frame } : null,
    });
  };

  const onPointerOut = (event: Event) => {
    if ((event as PointerEvent).relatedTarget === null) {
      loop.dispatch({ type: "Hovered", target: null });
    }
  };

  const suppressInteraction = (event: Event) => {
    if (!pickable(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  return {
    onClick: createClickHandler(context, loop, pickable),
    onFrameLeave: () => loop.dispatch({ type: "Hovered", target: null }),
    onPointerOut,
    onPointerOver,
    suppressInteraction,
  };
}

function createClickHandler(
  context: OverlayContext,
  loop: OverlayLoop,
  pickable: (event: Event) => Element | null
) {
  return (event: Event) => {
    const element = pickable(event);
    if (!element) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const mouse = event as MouseEvent;
    const picked: PickedTarget = {
      element,
      frame: context.target().frame,
      data: captureAnnotationTarget(element, context.resolver()),
    };
    loop.dispatch({
      type: "Picked",
      target: picked,
      extend: [mouse.metaKey, mouse.ctrlKey].some(Boolean),
    });
  };
}
