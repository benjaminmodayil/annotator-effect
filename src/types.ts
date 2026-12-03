import type { Layer } from "effect";

/** A position in a source file. Lines and columns are 1-based. */
export type SourceLocation = {
  filePath: string;
  lineNumber: number | null;
  columnNumber: number | null;
};

/**
 * Where `source` came from:
 *
 * - `element`: the picked element's own builder call site (resolution layer B).
 * - `ancestor-element`: the call site of the nearest ancestor element that the
 *   same component instance rendered (layer B, less precise).
 * - `component-definition`: the owning component's definition (layer C).
 */
export type SourceKind =
  "element" | "ancestor-element" | "component-definition";

export type AnnotationSource = SourceLocation & {
  componentName: string | null;
  kind: SourceKind;
};

/**
 * One component of the owner chain with its definition sites. `definitions`
 * is empty when the name is not in the registry (a library component or an
 * untransformed module), and has more than one entry when several
 * components share the name.
 */
export type ComponentFrame = {
  componentName: string;
  definitions: SourceLocation[];
};

export type AnnotationElement = {
  tagName: string;
  text: string;
  html: string;
  selector: string;
};

export type AnnotationTarget = {
  source: AnnotationSource | null;
  /** Component names from the owning component outwards to the root. */
  componentPath: string[];
  /** The effect/ui instance path, such as `/App/Sidebar[nav]/Card[]`. */
  instancePath: string | null;
  /** One frame per `componentPath` entry, in the same order. */
  componentStack: ComponentFrame[];
  element: AnnotationElement;
};

export type Annotation = {
  id: string;
  note: string;
  targets: AnnotationTarget[];
};

export type PageContext = {
  domain: string;
  path: string;
};

export type AnnotationCollection = {
  annotations: Annotation[];
  createdAt: string;
  page: PageContext;
};

export type AnnotatorOutput = "markdown" | "json" | "both";

export type AnnotatorTarget = Document | HTMLIFrameElement | null;

/** The corner the launcher, panel and toasts sit in. */
export type AnnotatorPosition =
  "bottom-right" | "bottom-left" | "top-right" | "top-left";

export type AnnotatorOptions = {
  /**
   * Whether the annotator runs. Defaults to `true` when the Vite plugin's
   * development client is active, and `false` otherwise, so a production
   * build that imports the annotator gets a no-op unless it passes `true`.
   */
  enabled?: boolean;
  /** Toggles picking. Default: `"alt+a"`. */
  hotkey?: string;
  /** Clipboard format. Default: `"markdown"`. */
  output?: AnnotatorOutput;
  /**
   * Default: `"bottom-right"`. The @effect/ui-devtools launcher also starts
   * at the bottom right, so pick another corner when both run.
   */
  position?: AnnotatorPosition;
  /** The document or same-origin iframe to annotate. Default: `document`. */
  target?: AnnotatorTarget;
  /** Called after the clipboard write succeeds. */
  onCollect?: (payload: AnnotationCollection) => void;
};

export type AnnotatorHandle = {
  /** Merges new options into the running annotator. */
  update: (options: AnnotatorOptions) => void;
  /** Removes the overlay and its listeners. Registered roots stay registered. */
  stop: () => void;
};

export type AnnotatorApi = {
  /**
   * Installs the effect/ui hook and mounts the overlay. Call it before the
   * app mounts so the app's roots are registered. Calling it again updates
   * the options of the running annotator.
   */
  start: (options?: AnnotatorOptions) => AnnotatorHandle;
  /**
   * A Layer for `BrowserHost.mount(...).pipe(Layer.provide(...))`. It
   * provides a numbering `MessageLog` and `BrowserHost.Controllables` to
   * the mount, and keeps the overlay mounted while it is built.
   */
  layer: (options?: AnnotatorOptions) => Layer.Layer<never>;
};
