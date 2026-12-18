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

function valueOrDefault<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

/**
 * The overlay of this window. Several callers may want it at once (the
 * Vite plugin's client, an app's `start` call with `onCollect`, a `layer`),
 * so each holds a claim and the overlay goes away with the last one.
 */
type Running = {
  options: AnnotatorOptions;
  overlay: OverlayController | undefined;
  claims: number;
  readonly mount: () => void;
  readonly unsubscribe: () => void;
};

const noopHandle: AnnotatorHandle = {
  update: () => undefined,
  stop: () => undefined,
};

/** Whether the Vite plugin's development client ran in this window. */
export function isDevClientActive(): boolean {
  return (
    (globalThis as unknown as Record<symbol, unknown>)[DEV_CLIENT_KEY] === true
  );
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
    hotkey: valueOrDefault(options.hotkey, DEFAULT_HOTKEY),
    output: valueOrDefault(options.output, "markdown"),
    position: valueOrDefault(options.position, "bottom-right"),
    target: valueOrDefault(options.target, null),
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
    return [
      window.frameElement?.hasAttribute(FRAME_TARGET_ATTRIBUTE) === true,
      getAgent().isOverlaySuppressed(),
    ].some(Boolean);
  } catch {
    return false;
  }
}

function createRunning(options: AnnotatorOptions): Running {
  const record: Omit<Running, "mount" | "unsubscribe"> = {
    options,
    overlay: undefined,
    claims: 0,
  };
  const mount = () => {
    if (
      [
        Boolean(record.overlay),
        record.claims === 0,
        isAnnotatedByParent(),
      ].some(Boolean)
    ) {
      return;
    }
    record.overlay = mountOverlay(
      document,
      settingsOf(record.options),
      (view) =>
        view === window ? getAgent() : valueOrDefault(readAgent(view), null)
    );
  };
  const unsubscribe = getAgent().onSuppressOverlay(() => {
    record.overlay?.destroy();
    record.overlay = undefined;
  });
  return Object.assign(record, { mount, unsubscribe });
}

function mountWhenReady(mount: () => void) {
  if (document.body) {
    mount();
  } else {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  }
}

/** Claims the overlay and returns the claim's handle. */
function claimOverlay(options: AnnotatorOptions): AnnotatorHandle {
  const slot = runningSlot();
  const running = slot.running ?? createRunning(options);
  slot.running = running;
  if (running.claims > 0) {
    running.options = mergeOptions(running.options, options);
    running.overlay?.update(settingsOf(running.options));
  }
  running.claims += 1;
  mountWhenReady(running.mount);

  let released = false;
  return {
    update: (next) => {
      running.options = mergeOptions(running.options, next);
      running.overlay?.update(settingsOf(running.options));
    },
    stop: () => {
      if (released) {
        return;
      }
      released = true;
      running.claims -= 1;
      if (running.claims > 0) {
        return;
      }
      running.overlay?.destroy();
      running.overlay = undefined;
      running.unsubscribe();
      if (slot.running === running) {
        delete slot.running;
      }
    },
  };
}

function start(options: AnnotatorOptions = {}): AnnotatorHandle {
  if (![isEnabled(options), typeof document !== "undefined"].every(Boolean)) {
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
      if (
        ![isEnabled(options), typeof document !== "undefined"].every(Boolean)
      ) {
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
  );
}

export const Annotator: AnnotatorApi = { start, layer };
