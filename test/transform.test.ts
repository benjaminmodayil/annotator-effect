import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import MagicString from "magic-string";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";

import type { AstNode } from "../src/vite/ast.js";
import { createLocator, transformModule } from "../src/vite/transform.js";

const ATTR = "data-effect-ui-source";

const parse = (code: string) =>
  parseSync("fixture.ts", code, { lang: "ts" }).program as unknown as AstNode;

function run(
  code: string,
  inputMap: Parameters<typeof transformModule>[1]["inputMap"] = null
) {
  return transformModule(code, {
    id: "/project/src/fixture.ts",
    filePath: "src/fixture.ts",
    parse,
    inputMap,
  });
}

/** 1-based `line:col` of the `occurrence`-th match of `needle` in `code`. */
function positionOf(code: string, needle: string, occurrence = 1): string {
  let index = -1;
  for (let count = 0; count < occurrence; count++) {
    index = code.indexOf(needle, index + 1);
    if (index === -1) {
      throw new Error(`"${needle}" #${occurrence} not found`);
    }
  }
  const before = code.slice(0, index).split("\n");
  return `${before.length}:${(before.at(-1)?.length ?? 0) + 1}`;
}

const header = `import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { Dialog, Field } from "effect/ui/kit"
`;

describe("transformModule", () => {
  it("annotates chained and called builders in a component view with original positions", () => {
    const code = `${header}
export const App = Html.component({ name: "App", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.main.class("app").children(
      h.h1("Title"),
      h.input.value("x")
    )
})
`;
    const result = run(code);
    expect(result).not.toBeNull();
    const out = result!.code;

    expect(out).toContain(
      `h.main.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.main")}").class("app")`
    );
    expect(out).toContain(
      `h.h1.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.h1")}").children("Title")`
    );
    expect(out).toContain(
      `h.input.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.input")}").value("x")`
    );
    expect(out).toContain(
      `__annotatorEffectRegister("src/fixture.ts", [["App",${positionOf(code, "Html.component").replace(":", ",")}]]);`
    );
  });

  it("follows a renamed helper parameter", () => {
    const code = `${header}
export const Card = Html.component({ name: "Card", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (html, _model) => html.section.class("card").children(html.p("body"))
})
`;
    const out = run(code)!.code;
    expect(out).toContain(
      `html.section.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "html.section")}")`
    );
    expect(out).toContain(
      `html.p.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "html.p")}").children("body")`
    );
  });

  it("annotates typed helpers and untyped local helpers called with h", () => {
    const code = `${header}
const Panel = <M>(ui: Html.H<M>) => ui.aside.class("panel")
function Row(x, label) {
  return x.li(label)
}
const Item = (y, label) => y.span(label)
export const List = Html.component({ name: "List", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => Panel(h).children(h.ul(Row(h, "a"), Row(h, "b")))
})
const unused = (z) => z.div
`;
    const result = run(code)!;
    const out = result.code;
    expect(out).toContain(
      `ui.aside.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "ui.aside")}")`
    );
    expect(out).toContain(
      `x.li.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "x.li")}").children(label)`
    );
    // Never called with h, so neither is touched.
    expect(out).toContain("y.span(label)");
    expect(out).toContain("const unused = (z) => z.div");
    // Local helpers are followed, not wrapped.
    expect(out).toContain(`Panel(h).children(`);
    expect(out).not.toContain("__annotatorEffectCall(Panel");
  });

  it("annotates nested chains, list rows and h.el", () => {
    const code = `${header}
export const Nested = Html.component({ name: "Nested", model: Schema.Array(Schema.String), message: Schema.Never }).make({
  init: () => [],
  update: ($) => $.model,
  view: (h, items) =>
    h.div.children(
      h.ul.class("rows").children(items.map((item) => h.li.key(item).children(item))),
      h.el("x-badge", "new").class("badge")
    )
})
`;
    const out = run(code)!.code;
    expect(out).toContain(
      `h.div.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.div")}").children(`
    );
    expect(out).toContain(
      `h.ul.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.ul")}").class("rows")`
    );
    expect(out).toContain(
      `h.li.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.li")}").key(item)`
    );
    expect(out).toContain(
      `h.el("x-badge", "new").attr("${ATTR}", "src/fixture.ts:${positionOf(code, 'h.el("x-badge"')}").class("badge")`
    );
  });

  it("annotates slot content and wraps calls it can't follow", () => {
    const code = `${header}
import { Collapsible } from "./Collapsible.ts"
export const Details = Html.component({ name: "Details", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Collapsible(h, {
      key: "links",
      slots: { summary: h.h3("Links"), body: [h.p("body")] }
    })
})
`;
    const out = run(code)!.code;
    expect(out).toContain(
      `h.h3.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.h3")}").children("Links")`
    );
    expect(out).toContain(
      `h.p.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.p")}").children("body")`
    );
    expect(out).toContain(`__annotatorEffectCall(Collapsible(h, {`);
    expect(out).toContain(
      `}), "src/fixture.ts:${positionOf(code, "Collapsible(h")}")`
    );
    expect(out).toContain(
      `import { call as __annotatorEffectCall, register as __annotatorEffectRegister } from "virtual:@mikuexe/annotator-effect/runtime";`
    );
    // Slot outlets are not elements.
    const slotUse = run(`${header}
export const Frame = Html.component({ name: "Frame", model: Schema.Struct({}), message: Schema.Never, slots: ["body"] }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.section(h.slots.body)
})
`)!.code;
    expect(slotUse).toContain("h.section.attr(");
    expect(slotUse).toContain("(h.slots.body)");
  });

  it("annotates builders handed to kit parts without touching the parts", () => {
    const code = `${header}
export const Rename = Html.component({ name: "Rename", model: Schema.Struct({ open: Schema.Boolean }), message: Schema.Never }).make({
  init: () => ({ open: false }),
  update: ($) => $.model,
  view: (h, model) =>
    Dialog(h, {
      props: { open: model.open },
      onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined, Settled: () => undefined },
      view: (dialog) =>
        h.div(
          dialog.trigger(h.button.class("button")).children("Rename"),
          dialog.title(h.h2).children("Rename note"),
          Field(h, {
            view: (field) => field.root(h.div.class("field")).children(field.label(h.label).children("Title"))
          })
        )
    })
})
`;
    const out = run(code)!.code;
    // Part functions named like tags stay as written.
    expect(out).toContain("dialog.trigger(");
    expect(out).toContain("dialog.title(");
    expect(out).toContain("field.label(");
    expect(out).toContain("field.root(");
    expect(out).not.toContain("field.label.attr");
    expect(out).not.toContain("dialog.title.attr");
    // The builders passed to parts are annotated.
    expect(out).toContain(
      `h.button.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "h.button")}").class("button")`
    );
    expect(out).toContain(
      `__annotatorEffectTag(h.h2, "src/fixture.ts:${positionOf(code, "h.h2")}")`
    );
    expect(out).toContain(
      `__annotatorEffectTag(h.label, "src/fixture.ts:${positionOf(code, "h.label")}")`
    );
    // Kit components get their call site as a fallback.
    expect(out).toContain(`__annotatorEffectCall(Dialog(h, {`);
    expect(out).toContain(`__annotatorEffectCall(Field(h, {`);
  });

  it("follows definitions written in pieces, fragments and h.lazy", () => {
    const code = `${header}
const EditorDef = Html.component({ name: "Editor", model: Schema.Array(Schema.String), message: Schema.Never })
const counter = EditorDef.fragment((u, n: number) => u.small(String(n)))
const row = (v, item: string) => v.li(item)
const editorView = EditorDef.view((h, items) =>
  h.div(counter(h, items.length), h.ul(items.map((item) => h.lazy(row, item))))
)
export const Editor = EditorDef.make({ init: () => [], update: ($) => $.model, view: editorView })
`;
    const out = run(code)!.code;
    expect(out).toContain(
      `u.small.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "u.small")}")`
    );
    expect(out).toContain(
      `v.li.attr("${ATTR}", "src/fixture.ts:${positionOf(code, "v.li")}")`
    );
    expect(out).toContain("counter(h, items.length)");
    expect(out).not.toContain("__annotatorEffectCall(counter");
    expect(out).toContain(
      `[["Editor",${positionOf(code, "Html.component").replace(":", ",")}]]`
    );
  });

  it("leaves shadowed names, other objects and unsafe forms alone", () => {
    const code = `${header}
const other = { div: 1, span: () => 2 }
export const Safe = Html.component({ name: "Safe", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const inner = (h) => h.div
    {
      const h = other
      h.span()
    }
    return h.div(h["span"]("computed"), h.p?.("optional"))
  }
})
`;
    const result = run(code)!;
    const out = result.code;
    expect(out).toContain("const inner = (h) => h.div\n");
    expect(out).toContain("h.span()\n");
    expect(out).toContain(`h["span"]("computed")`);
    expect(out).toContain(`h.p?.("optional")`);
    expect(result.analysis.skipped.map((entry) => entry.reason).sort()).toEqual(
      ["computed-member", "optional-call"]
    );
  });

  it("only annotates builders recognized as effect/ui code", () => {
    expect(
      run(`export const add = (a: number, b: number) => a + b\n`)
    ).toBeNull();
    // A view-like function with no definition, no typed h and no import from effect/ui.
    expect(run(`export const view = (h) => h.div.class("x")\n`)).toBeNull();
    // Look-alike constructors from other modules are not definitions.
    const source = `import { Html } from "./not-effect"
export const X = Html.component({ name: "X" }).make({ view: (h) => h.div.class("x") })
`;
    expect(run(source)).toBeNull();
    expect(
      run(source.replace("./not-effect", "effect/ui/html"))?.code
    ).toContain(
      'h.div.attr("data-effect-ui-source", "src/fixture.ts:2:68").class("x")'
    );
  });

  it("maps a call after the inserted source attribute back to its original location", () => {
    const code = `${header}
export const Mapped = Html.component({ name: "Mapped", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.footer.class("end")
})
`;
    const result = run(code)!;
    const [line, column] = positionOf(result.code, '.class("end")')
      .split(":")
      .map(Number) as [number, number];
    expect(line).toBe(8);
    expect(column).toBeGreaterThan(24);
    expect(
      originalPositionFor(new TraceMap(result.map.toString()), {
        line,
        column: column - 1,
      })
    ).toMatchObject({ source: "/project/src/fixture.ts", line: 8, column: 23 });
    expect(result.map.sourcesContent).toEqual([code]);
  });

  it("reports original positions when earlier transforms shifted the code", () => {
    const original = `${header}
export const Shifted = Html.component({ name: "Shifted", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.nav.children(
      h.a.attr("href", "/").children("Home")
    )
})
`;
    // An earlier plugin added a banner and indented one line.
    const earlier = new MagicString(original);
    earlier.prepend(
      "// banner line one\n// banner line two\nconst injected = 1;\n"
    );
    earlier.appendLeft(original.indexOf("h.a.attr"), "    ");
    const shifted = earlier.toString();
    const inputMap = earlier.generateMap({
      hires: true,
      source: "fixture.ts",
      includeContent: true,
    });

    const out = run(shifted, inputMap as never)!.code;
    expect(out).toContain(
      `h.nav.attr("${ATTR}", "src/fixture.ts:${positionOf(original, "h.nav")}")`
    );
    expect(out).toContain(
      `h.a.attr("${ATTR}", "src/fixture.ts:${positionOf(original, "h.a.attr")}")`
    );
    expect(out).toContain(
      `[["Shifted",${positionOf(original, "Html.component").replace(":", ",")}]]`
    );
  });
});

describe("createLocator", () => {
  it("counts lines and 1-based columns in UTF-16 offsets", () => {
    const code = "const a = '›';\nconst b = 2;\n  h.div";
    const locate = createLocator(code, null);
    expect(locate(0)).toEqual({ line: 1, column: 1 });
    expect(locate(code.indexOf("b"))).toEqual({ line: 2, column: 7 });
    expect(locate(code.indexOf("h.div"))).toEqual({ line: 3, column: 3 });
  });
});
