import { readAgent } from "../runtime/agent.js";
import type { AnnotatorTarget } from "../types.js";

export type ResolvedTarget = {
  readonly document: Document | null;
  readonly frame: HTMLIFrameElement | null;
};

export function suppressFrameOverlay(frame: HTMLIFrameElement) {
  try {
    readAgent(frame.contentWindow)?.suppressOverlay();
  } catch {
    // A cross-origin frame throws on access; it can't be annotated anyway.
  }
}

export function raise(host: HTMLElement) {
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

export function resolveTarget(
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
