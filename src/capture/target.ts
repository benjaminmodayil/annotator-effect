import type {
  AnnotationTarget,
  ComponentFrame,
} from "../types.js";
import { getElementSelector } from "./selector.js";
import { componentPathOf, resolveSource } from "./source.js";
import { attempt, getOuterHtml, textLimits, trimText } from "./text.js";
import type { SourceResolver } from "./types.js";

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
    instancePath: owner ? owner.path : null,
    componentStack,
    element: {
      tagName: element.tagName.toLowerCase(),
      text: trimText(element.textContent ?? "", textLimits.maxTextLength),
      html: trimText(getOuterHtml(element), textLimits.maxHtmlLength),
      selector: getElementSelector(element),
    },
  };
}
