/**
 * Names shared by the Vite plugin, the code it injects and the browser
 * runtime. They must agree, so they live in one place.
 */

/** The attribute the Vite plugin adds to element builders: `<file>:<line>:<column>`. */
export const SOURCE_ATTRIBUTE = "data-effect-ui-source";

/** Marks the overlay's host element, so picking and hit tests skip it. */
export const OVERLAY_ROOT_ATTRIBUTE = "data-mikuexe-annotator-root";

/** Set by a parent annotator on an iframe it annotates, so the framed page mounts no overlay of its own. */
export const FRAME_TARGET_ATTRIBUTE = "data-mikuexe-annotator-target";

/** The window slot effect/ui reads at mount time in development (effect/ui/html/internal/hotOn.ts). */
export const DEVTOOLS_HOOK_KEY: unique symbol = Symbol.for(
  "effect/ui/devtools"
) as never;

/** The per-window annotator agent. */
export const AGENT_KEY: unique symbol = Symbol.for(
  "@mikuexe/annotator-effect/agent"
) as never;

/** The component definition registry the injected code writes. */
export const REGISTRY_KEY: unique symbol = Symbol.for(
  "@mikuexe/annotator-effect/registry"
) as never;

/** Set by the Vite plugin's development client before the app's modules run. */
export const DEV_CLIENT_KEY: unique symbol = Symbol.for(
  "@mikuexe/annotator-effect/dev-client"
) as never;

/** The virtual module the Vite plugin serves to transformed modules. */
export const VIRTUAL_RUNTIME_ID = "virtual:@mikuexe/annotator-effect/runtime";

/** The URL of the development client the Vite plugin injects into HTML pages. */
export const CLIENT_URL = "/@mikuexe/annotator-effect/client";

export const DEFAULT_HOTKEY = "alt+a";
