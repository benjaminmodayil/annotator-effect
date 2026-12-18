import type { SourceResolver } from "../capture.js";
import { OVERLAY_ROOT_ATTRIBUTE } from "../constants.js";
import type {
  AnnotationCollection,
  AnnotatorOutput,
  AnnotatorPosition,
  AnnotatorTarget,
} from "../types.js";
import type { OverlayEvent, OverlayState, Transition } from "./machine.js";
import { overlayStyles } from "./styles.js";
import { resolveTarget } from "./target.js";
import type { ResolvedTarget } from "./target.js";
import { createView } from "./view.js";
import type { View } from "./view.js";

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

/**
 * The overlay's host, view and annotated target. Its parts share this and
 * nothing else; each keeps the state of its own job.
 */
export type OverlayContext = {
  readonly hostDocument: Document;
  readonly hostWindow: Window;
  readonly host: HTMLElement;
  readonly view: View;
  readonly settings: () => OverlaySettings;
  readonly target: () => ResolvedTarget;
  readonly resolver: () => SourceResolver | null;
  readonly useSettings: (next: OverlaySettings) => void;
  /** Re-resolves the target from the current settings, after a frame loads. */
  readonly refreshTarget: () => void;
};

/** The state machine and the effects of its transitions. */
export type OverlayLoop = {
  readonly state: () => OverlayState;
  readonly dispatch: (event: OverlayEvent) => Transition;
  readonly render: () => void;
  readonly scheduleRender: () => void;
  /** Stops drawing; returns `true` only for the first call. */
  readonly stop: () => boolean;
};

/** Whether the page's input reaches the overlay. */
export type Picking = {
  /** Stops picking, if it is on. */
  readonly stop: () => void;
  /** Follows the state: listens while it accepts picks. */
  readonly sync: (state: OverlayState) => void;
};

/** Late-bound picking, because dispatch and picking call each other. */
export type PickingRef = { current: Picking };

export type OverlayListeners = {
  readonly attach: () => void;
  readonly detach: () => void;
};

class OverlayNotReadyError extends Error {
  override readonly name = "OverlayNotReadyError";
}

/** Stands in for a part that the build below has not wired yet. */
export function notReady(): never {
  throw new OverlayNotReadyError();
}

/** Builds the host element and the view, and resolves the first target. */
export function createContext(
  hostDocument: Document,
  initialSettings: OverlaySettings,
  lookupResolver: ResolverLookup
): OverlayContext {
  let settings = initialSettings;
  let target = resolveTarget(settings.target, hostDocument);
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

  return {
    hostDocument,
    hostWindow,
    host,
    view,
    settings: () => settings,
    target: () => target,
    resolver: () => {
      const document = target.document;
      return lookupResolver(document ? document.defaultView : null);
    },
    useSettings: (next) => {
      const targetChanged = next.target !== settings.target;
      settings = next;
      if (targetChanged) {
        target = resolveTarget(settings.target, hostDocument);
      }
    },
    refreshTarget: () => {
      target = resolveTarget(settings.target, hostDocument);
    },
  };
}
