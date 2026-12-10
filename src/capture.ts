import { SOURCE_ATTRIBUTE } from "./constants.js";
import { componentNamesFromPath } from "./runtime/paths.js";
import type {
  AnnotationSource,
  AnnotationTarget,
  ComponentFrame,
  SourceLocation,
} from "./types.js";

const MAX_TEXT_LENGTH = 240;
const MAX_HTML_LENGTH = 640;
const MAX_SELECTOR_DEPTH = 6;
const SOURCE_SELECTOR = `[${SOURCE_ATTRIBUTE}]`;
// Matches SOURCE_ATTRIBUTE as serialized; outerHTML escapes quotes in values.
const SOURCE_ATTRIBUTE_IN_HTML = / data-effect-ui-source="[^"]*"/g;

/** The effect/ui instance that owns a node (resolution layer A). */
export type ComponentOwner = {
  /** The instance number its `MessageLog` entries carry. */
  instance: number;
  path: string;
  component: string;
  /** The path of the mounted root the instance belongs to. */
  rootPath: string;
};

/**
 * What capture asks of the runtime. Both lookups may be missing: capture
 * then keeps what the DOM alone can tell.
 */
export type SourceResolver = {
  /** Layer A: the owning instance of a node, if a registered root owns it. */
  ownerOf: (node: Node) => ComponentOwner | undefined;
  /** Layer C: definition sites recorded for a component name. */
  definitionsOf: (componentName: string) => SourceLocation[];
};

export function captureAnnotationTarget(
  element: Element,
  resolver: SourceResolver | null = null
): AnnotationTarget {
  const owner = attempt(() => resolver?.ownerOf(element));
  const componentPath = owner ? componentPathOf(owner) : [];
  const componentStack: ComponentFrame[] = componentPath.map(
    (componentName) => ({
      componentName,
      definitions: attempt(() => resolver?.definitionsOf(componentName)) ?? [],
    })
  );

  return {
    source: resolveSource(element, owner, resolver, componentStack),
    componentPath,
    instancePath: owner?.path ?? null,
    componentStack,
    element: {
      tagName: element.tagName.toLowerCase(),
      text: trimText(element.textContent ?? "", MAX_TEXT_LENGTH),
      html: trimText(getOuterHtml(element), MAX_HTML_LENGTH),
      selector: getElementSelector(element),
    },
  };
}

export function createAnnotationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `annotation-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Parses `<file>:<line>:<column>`, reading the numbers from the right. */
export function parseSourceAttribute(
  value: string | null
): SourceLocation | null {
  if (!value) {
    return null;
  }

  const match = /^(.+):(\d+):(\d+)$/.exec(value);
  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }

  return {
    filePath: match[1],
    lineNumber: Number(match[2]),
    columnNumber: Number(match[3]),
  };
}

export function getElementSelector(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && parts.length < MAX_SELECTOR_DEPTH) {
    parts.unshift(getSelectorPart(current));

    if (current.id) {
      break;
    }

    current = current.parentElement;
    if (current?.tagName.toLowerCase() === "html") {
      break;
    }
  }

  return parts.join(" ");
}

export function trimText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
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
  const componentName = owner?.component ?? null;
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

function resolveSource(
  element: Element,
  owner: ComponentOwner | undefined,
  resolver: SourceResolver | null,
  componentStack: ComponentFrame[]
): AnnotationSource | null {
  const site = closestAcrossShadow(element, SOURCE_SELECTOR);
  const location = parseSourceAttribute(
    site?.getAttribute(SOURCE_ATTRIBUTE) ?? null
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

  return (
    siteOwner?.instance === owner.instance &&
    siteOwner.rootPath === owner.rootPath
  );
}

function componentPathOf(owner: ComponentOwner): string[] {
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

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function getOuterHtml(element: Element): string {
  const html =
    typeof element.outerHTML === "string"
      ? element.outerHTML
      : `<${element.tagName.toLowerCase()}>`;

  return html.replace(SOURCE_ATTRIBUTE_IN_HTML, "");
}

function getSelectorPart(element: Element): string {
  const tagName = element.tagName.toLowerCase();

  if (element.id) {
    return `#${escapeIdentifier(element.id)}`;
  }

  const testId = element.getAttribute("data-testid");
  if (testId) {
    return `${tagName}[data-testid="${escapeAttribute(testId)}"]`;
  }

  const classes = Array.from(element.classList)
    .filter(Boolean)
    .slice(0, 2)
    .map((className) => `.${escapeIdentifier(className)}`)
    .join("");

  const siblingIndex = getNthOfType(element);
  const needsNth = siblingIndex > 1 || hasFollowingSiblingOfSameType(element);

  return `${tagName}${classes}${needsNth ? `:nth-of-type(${siblingIndex})` : ""}`;
}

function getNthOfType(element: Element): number {
  let index = 1;
  let sibling = element.previousElementSibling;

  while (sibling) {
    if (sibling.tagName === element.tagName) {
      index += 1;
    }
    sibling = sibling.previousElementSibling;
  }

  return index;
}

function hasFollowingSiblingOfSameType(element: Element): boolean {
  let sibling = element.nextElementSibling;

  while (sibling) {
    if (sibling.tagName === element.tagName) {
      return true;
    }
    sibling = sibling.nextElementSibling;
  }

  return false;
}

function escapeIdentifier(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }

  return value.replace(/[^\w-]/g, "\\$&");
}

function escapeAttribute(value: string): string {
  return value.replace(/"/g, '\\"');
}
