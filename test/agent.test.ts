// @vitest-environment happy-dom
import { Effect, Layer, Schema } from "effect";
import { BrowserHost, Html } from "effect/ui/html";
import * as MessageLog from "effect/ui/MessageLog";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Annotator } from "../src/annotator.js";
import { getAgent } from "../src/runtime/agent.js";

const HOOK = Symbol.for("effect/ui/devtools");
const AGENT = Symbol.for("@mikuexe/annotator-effect/agent");
const REGISTRY = Symbol.for("@mikuexe/annotator-effect/registry");
const slots = globalThis as unknown as Record<symbol, unknown>;

const Child = Html.component({
  name: "Child",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.p.attr("id", "child-text").children("child"),
});

const App = Html.component({
  name: "App",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.main
      .attr("id", "app-main")
      .children(
        h.h1.attr("id", "app-title").children("Title"),
        Child(h, { key: "c1" })
      ),
});

const settle = Effect.promise(
  () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 20);
    })
);

/** Mounts App for the duration of `use`. */
function withMountedApp<A>(
  use: (container: HTMLElement) => A,
  layer: Layer.Layer<never> = Layer.empty
): Promise<A> {
  const container = document.createElement("div");
  document.body.append(container);
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* BrowserHost.mountEffect(App, {}, container);
        yield* settle;
        return use(container);
      }).pipe(Effect.provide(layer))
    )
  );
}

/**
 * Reproduces how `DevTools.attach` uses the slot (internal/layer.ts in
 * @effect/ui-devtools 4.2.0): it asks the current hook to take over, then
 * writes its own, and its `takeOver` deletes the slot only if the slot
 * still holds its hook.
 */
function attachLikeDevTools() {
  const roots = new Set<BrowserHost.Controllable>();
  const mountedPaths: string[] = [];
  let active = true;
  const host = slots as Record<symbol, { takeOver?: () => void } | undefined>;
  host[HOOK]?.takeOver?.();
  const takeOver = () => {
    if (!active) {
      return;
    }
    active = false;
    if (host[HOOK]?.takeOver === takeOver) {
      Reflect.deleteProperty(host, HOOK);
    }
  };
  host[HOOK] = {
    messageLog: {
      enabled: true,
      record: (entry: MessageLog.Entry) => {
        if (active && entry._tag === "Mounted") {
          mountedPaths.push(entry.path);
        }
      },
    },
    controllables: {
      register: (root: BrowserHost.Controllable) => {
        roots.add(root);
        return () => roots.delete(root);
      },
    },
    takeOver,
  } as never;
  return { roots, mountedPaths, isActive: () => active };
}

function resetWindow() {
  for (const key of [
    HOOK,
    AGENT,
    REGISTRY,
    Symbol.for("@mikuexe/annotator-effect/running"),
  ]) {
    Reflect.deleteProperty(slots, key);
  }
  document.body.innerHTML = "";
}

beforeEach(resetWindow);
afterEach(resetWindow);

describe("agent", () => {
  it("resolves owners of mounted nodes only after the hook is installed", async () => {
    const agent = getAgent();
    const untrackedOwner = await withMountedApp(
      () => agent.ownerOf(document.querySelector("#app-title")!),
      Layer.succeed(BrowserHost.Controllables, agent.controllables)
    );
    expect(untrackedOwner).toBeUndefined();

    agent.installHook();

    const owners = await withMountedApp(() => ({
      roots: agent.roots().map((root) => root.path),
      title: agent.ownerOf(document.querySelector("#app-title")!),
      child: agent.ownerOf(document.querySelector("#child-text")!),
      text: agent.ownerOf(document.querySelector("#child-text")!.firstChild!),
    }));

    expect(owners.roots).toEqual(["/App"]);
    expect(owners.title).toMatchObject({
      component: "App",
      path: "/App",
      rootPath: "/App",
    });
    expect(owners.child).toMatchObject({
      component: "Child",
      path: "/App/Child[c1]",
      rootPath: "/App",
    });
    expect(owners.text?.component).toBe("Child");
    expect(agent.roots()).toEqual([]);
  });

  it("reads component definitions from the registry by name", () => {
    slots[REGISTRY] = new Map([
      ["src/a/Card.ts", [["Card", 3, 14]]],
      [
        "src/b/Card.ts",
        [
          ["Card", 9, 1],
          ["Other", 1, 1],
        ],
      ],
    ]);
    expect(getAgent().definitionsOf("Card")).toEqual([
      { filePath: "src/a/Card.ts", lineNumber: 3, columnNumber: 14 },
      { filePath: "src/b/Card.ts", lineNumber: 9, columnNumber: 1 },
    ]);
    expect(getAgent().definitionsOf("Missing")).toEqual([]);
  });
});

describe("coexisting with @effect/ui-devtools", () => {
  it("keeps a DevTools hook attached before the annotator", async () => {
    const devtools = attachLikeDevTools();
    const agent = getAgent();
    agent.installHook();

    const result = await withMountedApp(() => ({
      owner: agent.ownerOf(document.querySelector("#child-text")!),
      devtoolsRoots: devtools.roots.size,
    }));

    expect(result.owner?.component).toBe("Child");
    expect(result.devtoolsRoots).toBe(1);
    expect(devtools.mountedPaths).toEqual(["/App", "/App/Child[c1]"]);
  });

  it("keeps a DevTools hook attached after the annotator", async () => {
    const agent = getAgent();
    agent.installHook();
    const devtools = attachLikeDevTools();

    const result = await withMountedApp(() => ({
      owner: agent.ownerOf(document.querySelector("#app-title")!),
      devtoolsRoots: devtools.roots.size,
    }));

    expect(result.owner?.component).toBe("App");
    expect(result.devtoolsRoots).toBe(1);
    expect(devtools.mountedPaths).toEqual(["/App", "/App/Child[c1]"]);
    // The slot is still the annotator's.
    expect(agent.roots()).toEqual([]);
  });

  it("forwards takeOver to the DevTools hook and keeps working", async () => {
    const agent = getAgent();
    agent.installHook();
    const devtools = attachLikeDevTools();

    // An explicit DevTools.layer asks the slot's hook to take over.
    (slots[HOOK] as { takeOver: () => void }).takeOver();
    expect(devtools.isActive()).toBe(false);

    const owner = await withMountedApp(() =>
      agent.ownerOf(document.querySelector("#app-title")!)
    );
    expect(owner?.component).toBe("App");
    expect(devtools.roots.size).toBe(0);
  });
});

describe("Annotator.layer", () => {
  it("provides a numbering log and registers roots with the agent and the incoming registry", async () => {
    const incoming = new Set<BrowserHost.Controllable>();
    const below = Layer.succeed(BrowserHost.Controllables, {
      register: (root: BrowserHost.Controllable) => {
        incoming.add(root);
        return () => incoming.delete(root);
      },
    });
    const layer = Annotator.layer({ enabled: true }).pipe(Layer.provide(below));

    const result = await withMountedApp(
      () => ({
        owner: getAgent().ownerOf(document.querySelector("#child-text")!),
        incoming: incoming.size,
        overlay:
          document.querySelector("[data-mikuexe-annotator-root]") !== null,
      }),
      layer
    );

    expect(result.owner?.component).toBe("Child");
    expect(result.incoming).toBe(1);
    expect(result.overlay).toBe(true);
    expect(document.querySelector("[data-mikuexe-annotator-root]")).toBeNull();
  });

  it("forwards the app and child mount records to an enabled incoming log", async () => {
    const entries: MessageLog.Entry[] = [];
    const below = Layer.succeed(MessageLog.MessageLog, {
      enabled: true,
      record: (entry) => entries.push(entry),
    });
    await withMountedApp(
      () => undefined,
      Annotator.layer({ enabled: true }).pipe(Layer.provide(below))
    );
    expect(
      entries
        .filter((entry) => entry._tag === "Mounted")
        .map((entry) => entry.path)
    ).toEqual(["/App", "/App/Child[c1]"]);
  });

  it("tracks mounted components only when enabled", async () => {
    const owner = (container: HTMLElement) =>
      getAgent().ownerOf(container.querySelector("#app-title")!);

    await withMountedApp((container) => {
      expect(owner(container)).toBeUndefined();
      expect(
        document.querySelector("[data-mikuexe-annotator-root]")
      ).toBeNull();
      expect(slots[HOOK]).toBeUndefined();
    }, Annotator.layer());

    await withMountedApp(
      (container) => {
        expect(owner(container)?.component).toBe("App");
      },
      Annotator.layer({ enabled: true })
    );
  });
});
