const MAX_SELECTOR_DEPTH = 6;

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
  const needsNth = [
    siblingIndex > 1,
    hasFollowingSiblingOfSameType(element),
  ].some(Boolean);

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
