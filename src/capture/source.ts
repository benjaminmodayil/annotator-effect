import { SOURCE_ATTRIBUTE } from "../constants.js";
import { componentNamesFromPath } from "../runtime/paths.js";
import type {
  AnnotationSource,
  ComponentFrame,
  SourceLocation,
} from "../types.js";
import { attempt } from "./text.js";
import type { ComponentOwner, SourceResolver } from "./types.js";

const SOURCE_SELECTOR = `[${SOURCE_ATTRIBUTE}]`;

/** Parses `<file>:<line>:<column>`, reading the numbers from the right. */
export function parseSourceAttribute(
  value: string | null
): SourceLocation | null {
  if (!value) {
    return null;
  }

  const match = /^(.+):(\d+):(\d+)$/.exec(value);
  const filePath = match?.[1];
  if (!filePath) {
    return null;
  }

  return {
    filePath,
    lineNumber: Number(match[2]),
    columnNumber: Number(match[3]),
  };
}

// Layer A/B: a source attribute on the element or on an ancestor it owns.
function siteSource(
  element: Element,
  owner: ComponentOwner | undefined,
  resolver: SourceResolver | null,
  site: Element | null,
  location: SourceLocation | null
): AnnotationSource | null {
  if (!site || !location) {
    return null;
  }
  const componentName = owner ? owner.component : null;
  if (site === element) {
    return { ...location, componentName, kind: "element" };
  }
  if (
    isSameOwner(
      owner,
      attempt(() => resolver?.ownerOf(site))
    )
  ) {
    return { ...location, componentName, kind: "ancestor-element" };
  }
  return null;
}

export function resolveSource(
  element: Element,
  owner: ComponentOwner | undefined,
  resolver: SourceResolver | null,
  componentStack: ComponentFrame[]
): AnnotationSource | null {
  const site = closestAcrossShadow(element, SOURCE_SELECTOR);
  const location = parseSourceAttribute(
    site ? site.getAttribute(SOURCE_ATTRIBUTE) : null
  );
  const fromSite = siteSource(element, owner, resolver, site, location);
  if (fromSite) {
    return fromSite;
  }

  // Layer C: the innermost component with a recorded definition. A name that
  // several components share gives no single answer; the stack shows them all.
  const frame = componentStack.find((entry) => entry.definitions.length > 0);
  const definition =
    frame?.definitions.length === 1 ? frame.definitions[0] : undefined;
  return frame && definition
    ? {
        ...definition,
        componentName: frame.componentName,
        kind: "component-definition",
      }
    : null;
}

// Without layer A any ancestor site is the best evidence left. With it, an
// ancestor that another instance rendered would point at the wrong code.
function isSameOwner(
  owner: ComponentOwner | undefined,
  siteOwner: ComponentOwner | undefined
): boolean {
  if (!owner) {
    return true;
  }
  if (!siteOwner) {
    return false;
  }

  return [
    siteOwner.instance === owner.instance,
    siteOwner.rootPath === owner.rootPath,
  ].every(Boolean);
}

export function componentPathOf(owner: ComponentOwner): string[] {
  const names = componentNamesFromPath(owner.path, owner.rootPath);
  const innermostFirst = names.reverse();

  return innermostFirst[0] === owner.component
    ? innermostFirst
    : [owner.component];
}

function closestAcrossShadow(
  element: Element,
  selector: string
): Element | null {
  let current: Element | null = element;

  while (current) {
    const found = current.closest(selector);
    if (found) {
      return found;
    }

    const root = current.getRootNode();
    current = "host" in root ? (root.host as Element) : null;
  }

  return null;
}
