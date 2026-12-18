import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";

import type { SourceMapInput } from "@jridgewell/trace-mapping";
import type { HtmlTagDescriptor, Plugin } from "vite";

import {
  CLIENT_URL,
  DEV_CLIENT_KEY,
  REGISTRY_KEY,
  SOURCE_ATTRIBUTE,
  VIRTUAL_RUNTIME_ID,
} from "../constants.js";
import type { AnnotatorOutput, AnnotatorPosition } from "../types.js";
import type { AstNode } from "./ast.js";
import { transformModule } from "./transform.js";
import type {
  TransformModuleOptions,
  TransformModuleResult,
} from "./transform.js";

export type AnnotatorEffectPluginOptions = {
  /**
   * Injects the development client into each HTML page: it installs the
   * effect/ui hook before the app mounts and shows the overlay. Default
   * `true`. Pass `false` to set the annotator up in code with
   * `Annotator.start` or `Annotator.layer`; source attributes and the
   * component registry still apply.
   */
  readonly overlay?: boolean;
  /** Passed to the injected client. Default `"alt+a"`. */
  readonly hotkey?: string;
  /** Passed to the injected client. Default `"markdown"`. */
  readonly output?: AnnotatorOutput;
  /** Passed to the injected client. Default `"bottom-right"`. */
  readonly position?: AnnotatorPosition;
  /** Directory reported paths are relative to. Default: Vite's `root`. */
  readonly sourceRoot?: string;
};

const PACKAGE_NAME = "@mikuexe/annotator-effect";
const RESOLVED_RUNTIME_ID = `\0${VIRTUAL_RUNTIME_ID}`;
const RESOLVED_CLIENT_ID = "\0@mikuexe/annotator-effect/client";
const SCRIPT_ID = /\.[cm]?[jt]sx?$/;
const NODE_MODULES = /[/\\]node_modules[/\\]/;

const runtimeModule = `import * as View from "effect/ui/View";

const ATTRIBUTE = ${JSON.stringify(SOURCE_ATTRIBUTE)};
const registryKey = Symbol.for(${JSON.stringify(REGISTRY_KEY.description)});
const registry = (globalThis[registryKey] ??= new Map());

export function register(file, definitions) {
  registry.set(file, definitions);
}

function annotate(builder, location) {
  const annotated = builder.attr(ATTRIBUTE, location);
  return typeof builder === "function" ? View.shorthand(annotated) : annotated;
}

export function tag(builder, location) {
  return View.isElementBuilder(builder) ? annotate(builder, location) : builder;
}

export function call(result, location) {
  return View.isElementBuilder(result) && !Object.hasOwn(result.elementAttrs, ATTRIBUTE)
    ? annotate(result, location)
    : result;
}
`;

const clientModule = (options: AnnotatorEffectPluginOptions) => {
  const settings: Record<string, string> = {};
  if (options.hotkey) {
    settings.hotkey = options.hotkey;
  }
  if (options.output) {
    settings.output = options.output;
  }
  if (options.position) {
    settings.position = options.position;
  }
  return `import { Annotator } from ${JSON.stringify(PACKAGE_NAME)};

globalThis[Symbol.for(${JSON.stringify(DEV_CLIENT_KEY.description)})] = true;
Annotator.start({ ...${JSON.stringify(settings)}, enabled: true });
`;
};

type ModuleHookContext = {
  readonly sourceRoot: string;
  readonly inputMap: NonNullable<TransformModuleOptions["inputMap"]> | null;
  readonly parse: (source: string) => AstNode;
  readonly warn: (message: string) => void;
};

/** Transforms one module, and warns instead of failing when it cannot be parsed. */
function annotateModule(
  code: string,
  id: string,
  context: ModuleHookContext
): TransformModuleResult | null {
  if (
    [
      id.startsWith("\0"),
      id.includes("?"),
      !SCRIPT_ID.test(id),
      NODE_MODULES.test(id),
    ].some(Boolean)
  ) {
    return null;
  }

  try {
    return transformModule(code, {
      id,
      filePath: relative(context.sourceRoot, id).split(sep).join("/"),
      parse: context.parse,
      inputMap: context.inputMap,
    });
  } catch (error) {
    context.warn(
      `skipped source annotation for ${id}: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
}

/**
 * The development half of the annotator. In `vite dev` only, it
 *
 * - adds `data-effect-ui-source="<file>:<line>:<column>"` to element builders
 *   in view code (resolution layer B),
 * - registers each component definition's location by component name
 *   (layer C),
 * - injects a client that installs the effect/ui hook (layer A) and shows
 *   the overlay.
 *
 * Builds, previews and Vitest runs are left untouched.
 */
export function annotatorEffect(
  options: AnnotatorEffectPluginOptions = {}
): Plugin {
  const injectClient = options.overlay !== false;
  const state: PluginState = {
    sourceRoot: options.sourceRoot ?? process.cwd(),
    base: "/",
  };

  return {
    name: PACKAGE_NAME,
    enforce: "pre",
    apply: (_config, env) =>
      [env.command === "serve", env.isPreview !== true, !isVitest()].every(
        Boolean
      ),
    config: () => dependencyPrebundle(),
    configResolved: (config) => {
      state.sourceRoot = options.sourceRoot ?? config.root;
      state.base = config.base;
    },
    resolveId: (id) => resolveVirtualId(id, injectClient),
    load: (id) => loadVirtualModule(id, injectClient, options),
    transform: {
      filter: {
        id: { include: SCRIPT_ID, exclude: NODE_MODULES },
        code: "effect/ui",
      },
      handler(code, id) {
        return annotateModule(code, id, {
          sourceRoot: state.sourceRoot,
          parse: (source) =>
            this.parse(source, {
              lang: languageOf(id),
            }) as unknown as AstNode,
          inputMap: inputMapFor(code, id, () => this.getCombinedSourcemap()),
          warn: (message) => this.warn(message),
        });
      },
    },
    transformIndexHtml: () =>
      injectClient ? [clientScriptTag(state.base)] : [],
  };
}

/** The values `configResolved` fills in; hooks before it read the defaults. */
type PluginState = {
  sourceRoot: string;
  base: string;
};

function resolveVirtualId(id: string, injectClient: boolean) {
  if (id === VIRTUAL_RUNTIME_ID) {
    return RESOLVED_RUNTIME_ID;
  }
  if ([injectClient, id === CLIENT_URL].every(Boolean)) {
    return RESOLVED_CLIENT_ID;
  }
  return undefined;
}

function loadVirtualModule(
  id: string,
  injectClient: boolean,
  options: AnnotatorEffectPluginOptions
) {
  if (id === RESOLVED_RUNTIME_ID) {
    return runtimeModule;
  }
  if ([injectClient, id === RESOLVED_CLIENT_ID].every(Boolean)) {
    return clientModule(options);
  }
  return undefined;
}

function clientScriptTag(base: string): HtmlTagDescriptor {
  return {
    tag: "script",
    // Vite prefixes the page's own URLs with `base`, not a plugin's tags.
    attrs: { type: "module", src: base.slice(0, -1) + CLIENT_URL },
    injectTo: "head-prepend",
  };
}

// The injected client and the runtime helpers import these; listing them
// keeps Vite from finding them late and reloading the page. The annotator
// package itself is left to discovery, so a linked copy is never served
// from a stale prebundle.
function dependencyPrebundle() {
  return {
    optimizeDeps: {
      include: [
        "effect/ui/View",
        "effect/ui/MessageLog",
        "effect/ui/html/BrowserHost",
      ],
    },
  };
}

// Like @effect/ui-devtools, stay out of test runs: attributes would show up
// in every component snapshot.
function isVitest(): boolean {
  // eslint-disable-next-line n/no-process-env -- Vitest announces itself only through the environment.
  return "VITEST" in process.env;
}

function readSource(id: string): string | null {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- reads the module Vite is transforming.
    return readFileSync(id, "utf8");
  } catch {
    return null;
  }
}

function languageOf(id: string): "js" | "jsx" | "ts" | "tsx" {
  if (id.endsWith("x")) {
    return /\.[cm]?tsx$/.test(id) ? "tsx" : "jsx";
  }
  return /\.[cm]?ts$/.test(id) ? "ts" : "js";
}

/**
 * The map back to the original file, or `null` when `code` is the file as
 * written (the plugin runs before Vite's own transforms, so it usually is).
 */
function inputMapFor(
  code: string,
  id: string,
  combined: () => unknown
): SourceMapInput | null {
  if (readSource(id) === code) {
    return null;
  }

  const map = combined() as { mappings?: unknown } | null;
  const mappings = map?.mappings;
  return [typeof mappings === "string", mappings !== ""].every(Boolean)
    ? (map as SourceMapInput)
    : null;
}
