import * as BrowserHost from "effect/ui/html/BrowserHost";
import * as MessageLog from "effect/ui/MessageLog";

import type { ComponentOwner, SourceResolver } from "../capture.js";
import { AGENT_KEY, DEVTOOLS_HOOK_KEY, REGISTRY_KEY } from "../constants.js";
import type { SourceLocation } from "../types.js";

/**
 * The annotator's state for one window: the effect/ui roots it has seen and
 * the lookups capture needs. A parent page reads a framed page's agent to
 * resolve nodes inside that frame, since only the frame's own copy of
 * effect/ui knows the frame's roots.
 */
export type Agent = SourceResolver & {
  readonly version: 1;
  /** Registers each root that mounts with it. Pass it to a mount as `BrowserHost.Controllables`. */
  readonly controllables: BrowserHost.Controllables;
  readonly roots: () => readonly BrowserHost.Controllable[];
  /** Installs the window hook that effect/ui reads at mount time. */
  readonly installHook: () => void;
  /** Asks this window not to show its own overlay, because a parent annotates it. */
  readonly suppressOverlay: () => void;
  readonly isOverlaySuppressed: () => boolean;
  readonly onSuppressOverlay: (listener: () => void) => () => void;
};

/** `[componentName, line, column]`, as the injected code registers it. */
type RegisteredDefinition = readonly [string, number, number];

type DefinitionRegistry = Map<string, readonly RegisteredDefinition[]>;

type DevToolsHook = {
  readonly messageLog: MessageLog.MessageLog;
  readonly controllables: BrowserHost.Controllables;
  readonly takeOver?: () => void;
};

type WindowSlots = Record<symbol, unknown>;

/** The agent of the window this module runs in, created on first use. */
export function getAgent(): Agent {
  const slots = globalThis as unknown as WindowSlots;
  const existing = slots[AGENT_KEY] as Agent | undefined;
  if (existing?.version === 1) {
    return existing;
  }

  const agent = createAgent(slots);
  slots[AGENT_KEY] = agent;
  return agent;
}

/** The agent of another same-origin window, if that window runs the annotator. */
export function readAgent(view: Window | null | undefined): Agent | undefined {
  const agent = (view as unknown as WindowSlots | null | undefined)?.[
    AGENT_KEY
  ] as Agent | undefined;
  return agent?.version === 1 ? agent : undefined;
}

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

function createAgent(slots: WindowSlots): Agent {
  const roots = new Set<BrowserHost.Controllable>();
  const suppressListeners = new Set<() => void>();
  let suppressed = false;

  const controllables: BrowserHost.Controllables = {
    register: (root) => {
      roots.add(root);
      return () => {
        roots.delete(root);
      };
    },
  };

  const ownerOf = (node: Node): ComponentOwner | undefined => {
    for (const root of roots) {
      const found = BrowserHost.instanceAt(root, node);
      if (found) {
        return {
          instance: found.instance,
          path: found.path,
          component: found.component,
          rootPath: root.path,
        };
      }
    }

    return undefined;
  };

  return {
    version: 1,
    controllables,
    roots: () => [...roots],
    ownerOf,
    definitionsOf: (componentName) => definitionsIn(slots, componentName),
    installHook: () => installHook(slots, controllables),
    suppressOverlay: () => {
      if (suppressed) {
        return;
      }
      suppressed = true;
      suppressListeners.forEach((listener) => listener());
    },
    isOverlaySuppressed: () => suppressed,
    onSuppressOverlay: (listener) => {
      suppressListeners.add(listener);
      return () => suppressListeners.delete(listener);
    },
  };
}

function definitionsIn(
  slots: WindowSlots,
  componentName: string
): SourceLocation[] {
  const registry = slots[REGISTRY_KEY] as DefinitionRegistry | undefined;
  const found: SourceLocation[] = [];

  registry?.forEach((definitions, filePath) => {
    for (const [name, lineNumber, columnNumber] of definitions) {
      if (name === componentName) {
        found.push({ filePath, lineNumber, columnNumber });
      }
    }
  });

  return found;
}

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
function installHook(
  slots: WindowSlots,
  controllables: BrowserHost.Controllables
): void {
  const descriptor = Object.getOwnPropertyDescriptor(slots, DEVTOOLS_HOOK_KEY);
  // Read for identity and called with the slots object as `this`.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const currentGetter = descriptor?.get;
  if (
    [currentGetter, installedHooks.has(currentGetter as never)].every(Boolean)
  ) {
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
