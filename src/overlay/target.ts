import { parseSourceAttribute } from "../capture.js";
import type { SourceResolver } from "../capture.js";
import { SOURCE_ATTRIBUTE } from "../constants.js";
import { formatLocation } from "../format.js";
import { readAgent } from "../runtime/agent.js";
import type { Annotation, AnnotatorTarget } from "../types.js";
import type { StoredAnnotation } from "./machine.js";
import type { Rect } from "./view.js";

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

export function getRect(
  element: Element,
  frame: HTMLIFrameElement | null
): Rect {
  const rect = element.getBoundingClientRect();
  const frameRect = frame?.getBoundingClientRect();

  return {
    top: rect.top + (frameRect?.top ?? 0),
    left: rect.left + (frameRect?.left ?? 0),
    width: rect.width,
    height: rect.height,
  };
}

export function stripAnnotations(
  annotations: readonly StoredAnnotation[]
): Annotation[] {
  return annotations.map((annotation) => ({
    id: annotation.id,
    note: annotation.note,
    targets: annotation.targets.map((entry) => entry.data),
  }));
}

export function hoverLabel(
  element: Element,
  resolver: SourceResolver | null
): string {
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
