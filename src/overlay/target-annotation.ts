import { parseSourceAttribute } from "../capture.js";
import type { SourceResolver } from "../capture.js";
import { SOURCE_ATTRIBUTE } from "../constants.js";
import { formatLocation } from "../format.js";
import type { Annotation } from "../types.js";
import type { StoredAnnotation } from "./machine.js";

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
