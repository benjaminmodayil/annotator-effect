/**
 * The element builders `h` carries in effect/ui 4.2: `Html.containerTags`,
 * `Html.voidTags` and the SVG tags, where `text` is installed as `svgText`
 * because `h.text` makes a text node (effect/ui/html/Html.ts, `makeTags`).
 * Mirrored here because the plugin runs in Node and must not load effect's
 * browser vocabulary; the peer range stays on 4.2.x so the list holds.
 */
const CONTAINER_TAGS = [
  "a", "abbr", "address", "article", "aside", "audio", "b", "bdi", "bdo",
  "blockquote", "button", "canvas", "caption", "cite", "code", "colgroup",
  "data", "datalist", "dd", "del", "details", "dfn", "dialog", "div", "dl",
  "dt", "em", "fieldset", "figcaption", "figure", "footer", "form", "h1",
  "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "i", "iframe", "ins",
  "kbd", "label", "legend", "li", "main", "mark", "menu", "meter", "nav",
  "ol", "optgroup", "option", "output", "p", "picture", "pre", "progress",
  "q", "rp", "rt", "ruby", "s", "samp", "search", "section", "select",
  "slot", "small", "span", "strong", "sub", "summary", "sup", "table",
  "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul", "var",
  "video",
];

const VOID_TAGS = [
  "br", "col", "hr", "img", "input", "source", "textarea", "track", "wbr",
];

const SVG_TAGS = [
  "svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon",
  "rect", "svgText", "tspan", "textPath", "defs", "use", "symbol",
  "clipPath", "mask", "pattern", "marker", "linearGradient",
  "radialGradient", "stop", "filter", "image", "foreignObject",
];

export const ELEMENT_TAGS: ReadonlySet<string> = new Set([
  ...CONTAINER_TAGS,
  ...VOID_TAGS,
  ...SVG_TAGS,
]);

/** Type names that mark a parameter as an `h`: `Html.H<M>` and the `View` helper types. */
export const HELPER_TYPE_NAMES: ReadonlySet<string> = new Set([
  "H",
  "Helper",
  "HelperBase",
  "WithTags",
]);

export function isEffectUiSource(source: string | undefined): boolean {
  return source === "effect/ui" || (source?.startsWith("effect/ui/") ?? false);
}
