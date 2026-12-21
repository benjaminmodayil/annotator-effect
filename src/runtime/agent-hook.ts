import type * as BrowserHost from "effect/ui/html/BrowserHost";
import * as MessageLog from "effect/ui/MessageLog";

import { DEVTOOLS_HOOK_KEY } from "../constants.js";
import type { WindowSlots } from "./agent-types.js";

type DevToolsHook = {
  readonly messageLog: MessageLog.MessageLog;
  readonly controllables: BrowserHost.Controllables;
  readonly takeOver?: () => void;
};

/**
 * A log that only switches numbering on. effect/ui numbers instances, which
 * `instanceAt` needs, only while an enabled `MessageLog` is provided and its
 * recorder is loaded (effect/ui/internal/runtime.ts). Reading
 * `MessageLog.noop` keeps the `effect/ui/MessageLog` import, whose module
 * body loads that recorder.
 */
export const numberingLog: MessageLog.MessageLog = {
  enabled: !MessageLog.noop.enabled,
  record: () => undefined,
};

const installedHooks = new WeakSet<object>();

/**
 * Takes the window slot that effect/ui's development build reads when a root
 * mounts (`Symbol.for("effect/ui/devtools")`, read in
 * effect/ui/html/internal/hotOn.ts). `@effect/ui-devtools` uses the same slot
 * through `DevTools.attach` and replaces whatever is there, so the slot
 * becomes an accessor: a hook that DevTools writes is kept as `other` and
 * every root is registered with both. DevTools' `takeOver`, which an explicit
 * `DevTools.layer` calls, is forwarded to the hook it belongs to.
 */
export function installHook(
  slots: WindowSlots,
  controllables: BrowserHost.Controllables
): void {
  const descriptor = Object.getOwnPropertyDescriptor(slots, DEVTOOLS_HOOK_KEY);
  // Read for identity and called with the slots object as `this`.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const currentGetter = descriptor?.get;
  if (currentGetter && installedHooks.has(currentGetter)) {
    return;
  }

  let other = (
    currentGetter ? currentGetter.call(slots) : descriptor?.value
  ) as DevToolsHook | undefined;

  const hook: Required<DevToolsHook> = {
    get messageLog() {
      return other?.messageLog.enabled ? other.messageLog : numberingLog;
    },
    controllables: {
      register: (root) => {
        const unregisterOwn = controllables.register(root);
        const unregisterOther = other?.controllables.register(root);
        return () => {
          unregisterOther?.();
          unregisterOwn();
        };
      },
    },
    takeOver: () => {
      const previous = other;
      other = undefined;
      previous?.takeOver?.();
    },
  };

  const get = () => hook;
  installedHooks.add(get);
  Object.defineProperty(slots, DEVTOOLS_HOOK_KEY, {
    configurable: true,
    enumerable: false,
    get,
    set: (value: DevToolsHook | undefined) => {
      if (value !== hook) {
        other = value;
      }
    },
  });
}
