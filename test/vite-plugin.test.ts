import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import MagicString from "magic-string";
import { build, createServer } from "vite";
import type { Plugin, ViteDevServer } from "vite";
import { afterEach, describe, expect, it } from "vitest";

import { annotatorEffect } from "../src/vite/index.js";

const root = fileURLToPath(new URL("fixtures/app", import.meta.url));
const appSource = readFileSync(`${root}/src/App.ts`, "utf8");
const helpersSource = readFileSync(`${root}/src/helpers.ts`, "utf8");

/** 1-based `line:col` of the first match of `needle`. */
function positionOf(code: string, needle: string): string {
  const index = code.indexOf(needle);
  if (index === -1) {
    throw new Error(`"${needle}" not found`);
  }
  const before = code.slice(0, index).split("\n");
  return `${before.length}:${(before.at(-1)?.length ?? 0) + 1}`;
}

/** The source attribute of the element with `id` in rendered HTML. */
function sourceOfId(html: string, id: string): string | undefined {
  const tag = new RegExp(`<[a-z0-9]+[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0];
  return tag ? /data-effect-ui-source="([^"]+)"/.exec(tag)?.[1] : undefined;
}

// The plugin stays out of Vitest runs, like @effect/ui-devtools; these tests
// start their own dev server, so they lift that guard while it starts.
async function startServer(plugins: Plugin[]): Promise<ViteDevServer> {
  const vitest = process.env.VITEST;
  delete process.env.VITEST;
  try {
    return await createServer({
      root,
      configFile: false,
      logLevel: "silent",
      appType: "custom",
      server: { middlewareMode: true, hmr: false, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
      plugins,
    });
  } finally {
    process.env.VITEST = vitest;
  }
}

async function renderFixture(server: ViteDevServer): Promise<string> {
  const module = (await server.ssrLoadModule("/src/render.ts")) as {
    render: () => Promise<string>;
  };
  return module.render();
}

let server: ViteDevServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("annotatorEffect in vite dev", () => {
  it("renders source attributes that point at the original lines", async () => {
    server = await startServer([annotatorEffect({ overlay: false })]);
    const html = await renderFixture(server);

    // A renamed `h`, chained.
    expect(sourceOfId(html, "app-main")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.main")}`
    );
    // A typed helper in another module: the element's own line in that module.
    expect(sourceOfId(html, "panel")).toBe(
      `src/helpers.ts:${positionOf(helpersSource, "ui.aside")}`
    );
    // Called inside a nested chain.
    expect(sourceOfId(html, "title")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.h1")}`
    );
    // Slot content passed to a child component.
    expect(sourceOfId(html, "summary")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.h2")}`
    );
    expect(sourceOfId(html, "body")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.p")}`
    );
    // Builders handed to kit parts.
    expect(sourceOfId(html, "switch")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.button")}`
    );
    expect(sourceOfId(html, "thumb")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.span")}`
    );
    // A kit component that draws its own element gets its call site.
    expect(sourceOfId(html, "kit-button")).toBe(
      `src/App.ts:${positionOf(appSource, "Button(ui")}`
    );
    // A helper typed with an app alias can't be followed; its call site is used.
    expect(html).toContain(
      `data-effect-ui-source="src/App.ts:${positionOf(appSource, "Badge(ui")}"`
    );
  });

  it("traces positions through an earlier transform's source map", async () => {
    const shift: Plugin = {
      name: "test:shift-lines",
      enforce: "pre",
      transform(code, id) {
        if (!id.endsWith("/src/App.ts")) {
          return null;
        }
        const output = new MagicString(code);
        output.prepend("// line added by an earlier plugin\n// and another\n");
        output.appendLeft(code.indexOf("ui.main"), "  ");
        return {
          code: output.toString(),
          map: output.generateMap({ hires: true, source: id }),
        };
      },
    };
    server = await startServer([shift, annotatorEffect({ overlay: false })]);
    const transformed = await server.transformRequest("/src/App.ts");
    expect(transformed?.code).toContain("line added by an earlier plugin");

    const html = await renderFixture(server);
    expect(sourceOfId(html, "app-main")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.main")}`
    );
    expect(sourceOfId(html, "title")).toBe(
      `src/App.ts:${positionOf(appSource, "ui.h1")}`
    );
  });

  it("serves the registry runtime and registers component definitions", async () => {
    server = await startServer([annotatorEffect({ overlay: false })]);
    const transformed = await server.transformRequest("/src/App.ts");
    expect(transformed?.code).toContain(
      "virtual:@mikuexe/annotator-effect/runtime"
    );
    const [line, column] = positionOf(appSource, "Html.component").split(":");
    expect(transformed?.code.replace(/\s+/g, "")).toContain(
      `__annotatorEffectRegister("src/App.ts",[["App",${line},${column}]]);`
    );
    expect(transformed?.map).toBeTruthy();

    await renderFixture(server);
    const registry = (globalThis as Record<symbol, unknown>)[
      Symbol.for("@mikuexe/annotator-effect/registry")
    ] as Map<string, unknown>;
    expect(registry.get("src/App.ts")).toEqual([
      [
        "App",
        ...positionOf(appSource, "Html.component").split(":").map(Number),
      ],
    ]);
    expect(registry.get("src/Collapsible.ts")).toEqual([
      ["Collapsible", 7, 28],
    ]);
  });

  it("injects the client before the app's scripts", async () => {
    server = await startServer([annotatorEffect({ hotkey: "alt+k" })]);
    const html = await server.transformIndexHtml(
      "/",
      readFileSync(`${root}/index.html`, "utf8")
    );
    const clientIndex = html.indexOf('src="/@mikuexe/annotator-effect/client"');
    expect(clientIndex).toBeGreaterThan(-1);
    expect(clientIndex).toBeLessThan(html.indexOf('src="/src/main.ts"'));

    const client = await server.pluginContainer.load(
      "\0@mikuexe/annotator-effect/client"
    );
    const clientCode =
      typeof client === "string" ? client : (client?.code ?? "");
    expect(clientCode).toContain(
      'Annotator.start({ ...{"hotkey":"alt+k"}, enabled: true })'
    );
  });
});

describe("annotatorEffect outside vite dev", () => {
  it("applies to `vite dev` only", () => {
    const plugin = annotatorEffect();
    const apply = plugin.apply as (config: object, env: object) => boolean;
    const vitest = process.env.VITEST;
    delete process.env.VITEST;
    try {
      expect(apply({}, { command: "serve", mode: "development" })).toBe(true);
      expect(apply({}, { command: "build", mode: "production" })).toBe(false);
      expect(
        apply({}, { command: "serve", mode: "production", isPreview: true })
      ).toBe(false);
    } finally {
      process.env.VITEST = vitest;
    }
    expect(apply({}, { command: "serve", mode: "development" })).toBe(false);
  });

  it("leaves production builds without source attributes or the runtime", async () => {
    const vitest = process.env.VITEST;
    delete process.env.VITEST;
    let output: unknown;
    try {
      output = await build({
        root,
        configFile: false,
        logLevel: "silent",
        plugins: [annotatorEffect()],
        build: { write: false, minify: false },
      });
    } finally {
      process.env.VITEST = vitest;
    }
    const outputs = (Array.isArray(output) ? output : [output]) as {
      output: { type: string; code?: string; source?: unknown }[];
    }[];
    const text = outputs
      .flatMap((result) => result.output)
      .map((file) => file.code ?? String(file.source ?? ""))
      .join("\n");

    expect(text).toContain("Fixture");
    expect(text).not.toContain("data-effect-ui-source");
    expect(text).not.toContain("annotator-effect");
  });
});
