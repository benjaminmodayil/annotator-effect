import { SOURCE_ATTRIBUTE } from "../constants.js";

const MAX_TEXT_LENGTH = 240;
const MAX_HTML_LENGTH = 640;
// Matches SOURCE_ATTRIBUTE as serialized; outerHTML escapes quotes in values.
const SOURCE_ATTRIBUTE_IN_HTML = new RegExp(
  ` ${SOURCE_ATTRIBUTE}="[^"]*"`,
  "g"
);

export function createAnnotationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `annotation-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function trimText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/g, " ").trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function getOuterHtml(element: Element): string {
  const html = element.outerHTML;

  return html.replace(SOURCE_ATTRIBUTE_IN_HTML, "");
}

export function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export const textLimits = {
  maxTextLength: MAX_TEXT_LENGTH,
  maxHtmlLength: MAX_HTML_LENGTH,
};
