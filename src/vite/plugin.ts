import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";

import type { SourceMapInput } from "@jridgewell/trace-mapping";
import type { Plugin } from "vite";

import {
  CLIENT_URL,
  DEV_CLIENT_KEY,
  REGISTRY_KEY,
  SOURCE_ATTRIBUTE,
  VIRTUAL_RUNTIME_ID,
} from "../constants.js";
import type { AnnotatorOutput } from "../types.js";
import type { AstNode } from "./ast.js";
import { transformModule } from "./transform.js";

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
  return `import { Annotator } from ${JSON.stringify(PACKAGE_NAME)};

globalThis[Symbol.for(${JSON.stringify(DEV_CLIENT_KEY.description)})] = true;
Annotator.start({ ...${JSON.stringify(settings)}, enabled: true });
`;
};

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
export function annotatorEffect(options: AnnotatorEffectPluginOptions = {}): Plugin {
  const injectClient = options.overlay !== false;
  let sourceRoot = options.sourceRoot ?? process.cwd();
  let base = "/";

  return {
    name: PACKAGE_NAME,
    enforce: "pre",
    apply: (_config, env) =>
      env.command === "serve" && env.isPreview !== true && !("VITEST" in process.env),
    config: () => ({
      optimizeDeps: {
        include: [
          "effect/ui/View",
          "effect/ui/MessageLog",
          "effect/ui/html/BrowserHost",
          ...(injectClient ? [PACKAGE_NAME] : []),
        ],
      },
    }),
    configResolved: (config) => {
      sourceRoot = options.sourceRoot ?? config.root;
      base = config.base;
    },
    resolveId: (id) => {
      if (id === VIRTUAL_RUNTIME_ID) {
        return RESOLVED_RUNTIME_ID;
      }
      if (injectClient && id === CLIENT_URL) {
        return RESOLVED_CLIENT_ID;
      }
      return undefined;
    },
    load: (id) => {
      if (id === RESOLVED_RUNTIME_ID) {
        return runtimeModule;
      }
      if (injectClient && id === RESOLVED_CLIENT_ID) {
        return clientModule(options);
      }
      return undefined;
    },
    transform: {
      filter: {
        id: { include: SCRIPT_ID, exclude: NODE_MODULES },
        code: "effect/ui",
      },
      handler(code, id) {
        if (id.startsWith("\0") || id.includes("?") || !SCRIPT_ID.test(id) || NODE_MODULES.test(id)) {
          return null;
        }

        try {
          return transformModule(code, {
            id,
            filePath: relative(sourceRoot, id).split(sep).join("/"),
            parse: (source) =>
              this.parse(source, { lang: languageOf(id) }) as unknown as AstNode,
            inputMap: inputMapFor(code, id, () => this.getCombinedSourcemap()),
          });
        } catch (error) {
          this.warn(
            `skipped source annotation for ${id}: ${error instanceof Error ? error.message : String(error)}`
          );
          return null;
        }
      },
    },
    transformIndexHtml: () =>
      injectClient
        ? [
            {
              tag: "script",
              // Vite prefixes the page's own URLs with `base`, not a plugin's tags.
              attrs: { type: "module", src: base.slice(0, -1) + CLIENT_URL },
              injectTo: "head-prepend",
            },
          ]
        : [],
  };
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
  let original: string | null = null;
  try {
    original = readFileSync(id, "utf8");
  } catch {
    original = null;
  }
  if (original === code) {
    return null;
  }

  const map = combined() as { mappings?: unknown } | null;
  return map && typeof map.mappings === "string" && map.mappings !== ""
    ? (map as SourceMapInput)
    : null;
}
