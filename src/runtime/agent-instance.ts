import * as BrowserHost from "effect/ui/html/BrowserHost";

import type { ComponentOwner } from "../capture.js";
import { AGENT_KEY, REGISTRY_KEY } from "../constants.js";
import type { SourceLocation } from "../types.js";
import { installHook } from "./agent-hook.js";
import type { Agent, WindowSlots } from "./agent-types.js";

/** `[componentName, line, column]`, as the injected code registers it. */
type RegisteredDefinition = readonly [string, number, number];

type DefinitionRegistry = Map<string, readonly RegisteredDefinition[]>;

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
