import { Context, Effect, Layer } from "effect";
import * as BrowserHost from "effect/ui/html/BrowserHost";
import * as MessageLog from "effect/ui/MessageLog";

import {
  DEFAULT_HOTKEY,
  DEV_CLIENT_KEY,
  FRAME_TARGET_ATTRIBUTE,
} from "./constants.js";
import { mountOverlay } from "./overlay/overlay.js";
import type { OverlayController, OverlaySettings } from "./overlay/overlay.js";
import { getAgent, numberingLog, readAgent } from "./runtime/agent.js";
import type {
  AnnotatorApi,
  AnnotatorHandle,
  AnnotatorOptions,
} from "./types.js";

const RUNNING_KEY = Symbol.for("@mikuexe/annotator-effect/running");

/**
 * The overlay of this window. Several callers may want it at once (the
 * Vite plugin's client, an app's `start` call with `onCollect`, a `layer`),
 * so each holds a claim and the overlay goes away with the last one.
 */
type Running = {
  options: AnnotatorOptions;
  overlay: OverlayController | undefined;
  claims: number;
  unsubscribe: () => void;
};

const noopHandle: AnnotatorHandle = {
  update: () => {},
  stop: () => {},
};

/** Whether the Vite plugin's development client ran in this window. */
export function isDevClientActive(): boolean {
  return (globalThis as unknown as Record<symbol, unknown>)[DEV_CLIENT_KEY] === true;
}

function isEnabled(options: AnnotatorOptions): boolean {
  return options.enabled ?? isDevClientActive();
}

function runningSlot(): { running?: Running } {
  const slots = globalThis as unknown as Record<symbol, { running?: Running }>;
  slots[RUNNING_KEY] ??= {};
  return slots[RUNNING_KEY];
}

function settingsOf(options: AnnotatorOptions): OverlaySettings {
  return {
    hotkey: options.hotkey ?? DEFAULT_HOTKEY,
    output: options.output ?? "markdown",
    target: options.target ?? null,
    onCollect: options.onCollect,
  };
}

function mergeOptions(
  current: AnnotatorOptions,
  next: AnnotatorOptions
): AnnotatorOptions {
  const merged: AnnotatorOptions = { ...current };
  for (const [key, value] of Object.entries(next)) {
    if (value !== undefined) {
      (merged as Record<string, unknown>)[key] = value;
    }
  }
  return merged;
}

// A page framed by an annotating parent leaves the overlay to the parent.
function isAnnotatedByParent(): boolean {
  try {
    return (
      window.frameElement?.hasAttribute(FRAME_TARGET_ATTRIBUTE) === true ||
      getAgent().isOverlaySuppressed()
    );
  } catch {
    return false;
  }
}

function mountWhenReady(running: Running) {
  const mount = () => {
    if (running.overlay || running.claims === 0 || isAnnotatedByParent()) {
      return;
    }
    running.overlay = mountOverlay(
      document,
      settingsOf(running.options),
      (view) => (view === window ? getAgent() : (readAgent(view) ?? null))
    );
  };

  if (document.body) {
    mount();
  } else {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  }
}

/** Claims the overlay and returns the claim's handle. */
function claimOverlay(options: AnnotatorOptions): AnnotatorHandle {
  const slot = runningSlot();
  let running = slot.running;

  if (running) {
    running.options = mergeOptions(running.options, options);
    running.overlay?.update(settingsOf(running.options));
    running.claims += 1;
  } else {
    const created: Running = {
      options,
      overlay: undefined,
      claims: 1,
      unsubscribe: () => {},
    };
    created.unsubscribe = getAgent().onSuppressOverlay(() => {
      created.overlay?.destroy();
      created.overlay = undefined;
    });
    slot.running = created;
    running = created;
  }

  mountWhenReady(running);

  let released = false;
  const current = running;
  return {
    update: (next) => {
      current.options = mergeOptions(current.options, next);
      current.overlay?.update(settingsOf(current.options));
    },
    stop: () => {
      if (released) {
        return;
      }
      released = true;
      current.claims -= 1;
      if (current.claims > 0) {
        return;
      }
      current.overlay?.destroy();
      current.unsubscribe();
      if (slot.running === current) {
        delete slot.running;
      }
    },
  };
}

function start(options: AnnotatorOptions = {}): AnnotatorHandle {
  if (!isEnabled(options) || typeof document === "undefined") {
    return noopHandle;
  }

  getAgent().installHook();
  return claimOverlay(options);
}

function combineControllables(
  first: BrowserHost.Controllables,
  second: BrowserHost.Controllables
): BrowserHost.Controllables {
  if (first === second) {
    return first;
  }
  return {
    register: (root) => {
      const unregisterFirst = first.register(root);
      const unregisterSecond = second.register(root);
      return () => {
        unregisterSecond();
        unregisterFirst();
      };
    },
  };
}

function layer(options: AnnotatorOptions = {}): Layer.Layer<never> {
  return Layer.effectContext(
    Effect.gen(function* () {
      if (!isEnabled(options) || typeof document === "undefined") {
        return Context.empty();
      }

      // What the layer receives, such as `DevTools.layer` provided below it,
      // keeps working: an enabled log passes through, and roots register
      // with both registries.
      const incomingLog = yield* MessageLog.MessageLog;
      const incomingControllables = yield* BrowserHost.Controllables;
      const agent = getAgent();
      const handle = claimOverlay(options);
      yield* Effect.addFinalizer(() => Effect.sync(handle.stop));

      return Context.make(
        MessageLog.MessageLog,
        incomingLog.enabled ? incomingLog : numberingLog
      ).pipe(
        Context.add(
          BrowserHost.Controllables,
          combineControllables(incomingControllables, agent.controllables)
        )
      );
    })
  ) as Layer.Layer<never>;
}

export const Annotator: AnnotatorApi = { start, layer };
