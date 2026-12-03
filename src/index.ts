export { Annotator, isDevClientActive } from "./annotator.js";
export {
  captureAnnotationTarget,
  createAnnotationId,
  getElementSelector,
  parseSourceAttribute,
  trimText,
} from "./capture.js";
export type { ComponentOwner, SourceResolver } from "./capture.js";
export { copyTextToClipboard } from "./clipboard.js";
export { SOURCE_ATTRIBUTE } from "./constants.js";
export {
  createAnnotationCollection,
  formatAnnotationCollection,
  formatMarkdown,
  getPageContext,
} from "./format.js";
export type {
  Annotation,
  AnnotationCollection,
  AnnotationElement,
  AnnotationSource,
  AnnotationTarget,
  AnnotatorApi,
  AnnotatorHandle,
  AnnotatorOptions,
  AnnotatorOutput,
  AnnotatorPosition,
  AnnotatorTarget,
  ComponentFrame,
  PageContext,
  SourceKind,
  SourceLocation,
} from "./types.js";
