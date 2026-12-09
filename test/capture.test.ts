// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";

import {
  captureAnnotationTarget,
  getElementSelector,
  parseSourceAttribute,
  trimText,
} from "../src/capture.js";
import type { ComponentOwner, SourceResolver } from "../src/capture.js";
import { componentNamesFromPath } from "../src/runtime/paths.js";

const ATTR = "data-effect-ui-source";

function resolver(
  owners: Map<Element, ComponentOwner>,
  definitions: Record<
    string,
    { filePath: string; lineNumber: number; columnNumber: number }[]
  > = {}
): SourceResolver {
  return {
    ownerOf: (node) => {
      let current: Node | null = node;
      while (current) {
        const found = owners.get(current as Element);
        if (found) {
          return found;
        }
        current = current.parentNode;
      }
      return undefined;
    },
    definitionsOf: (name) => definitions[name] ?? [],
  };
}

const owner = (
  path: string,
  component: string,
  instance = 1
): ComponentOwner => ({
  instance,
  path,
  component,
  rootPath: "/App",
});

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("componentNamesFromPath", () => {
  it("reads component names and skips keys and slots", () => {
    expect(componentNamesFromPath("/App", "/App")).toEqual(["App"]);
    expect(
      componentNamesFromPath(
        "/App/NoteDetails[]/Collapsible[links]/[body]/NoteLinkPicker[]",
        "/App"
      )
    ).toEqual(["App", "NoteDetails", "Collapsible", "NoteLinkPicker"]);
  });

  it("handles keyed roots, root names with slashes and escaped segments", () => {
    expect(componentNamesFromPath("/Widget[a]/Row[r1]", "/Widget[a]")).toEqual([
      "Widget",
      "Row",
    ]);
    expect(
      componentNamesFromPath("/test/Badge/Inner[]", "/test/Badge")
    ).toEqual(["test/Badge", "Inner"]);
    expect(componentNamesFromPath("/App/A%5Bb[k%2F]/C[x]", "/App")).toEqual([
      "App",
      "A[b",
      "C",
    ]);
    // A key holding "]/" is written "]%2F".
    expect(componentNamesFromPath("/App/Row[a]%2Fb]", "/App")).toEqual([
      "App",
      "Row",
    ]);
  });

  it("reads a valid path and rejects paths outside the root or malformed paths", () => {
    expect(componentNamesFromPath("/App/Row[a]", "/App")).toEqual([
      "App",
      "Row",
    ]);
    expect(componentNamesFromPath("/Other/X[]", "/App")).toEqual([]);
    expect(componentNamesFromPath("/App/NoKey", "/App")).toEqual([]);
    expect(componentNamesFromPath("/App/Row[a]/b]", "/App")).toEqual([]);
  });
});

describe("captureAnnotationTarget", () => {
  it("captures tag, text, HTML without source attributes, and a selector", () => {
    document.body.innerHTML = `<main id="root"><section class="hero card"><button class="cta" ${ATTR}="src/App.ts:4:7">  Start   now </button></section></main>`;
    const button = document.querySelector("button")!;
    const target = captureAnnotationTarget(button);

    expect(target.element).toEqual({
      tagName: "button",
      text: "Start now",
      // Whitespace collapses as in annotator-react's capture.
      html: '<button class="cta"> Start now </button>',
      selector: "#root section.hero.card button.cta",
    });
    expect(target.source).toEqual({
      filePath: "src/App.ts",
      lineNumber: 4,
      columnNumber: 7,
      componentName: null,
      kind: "element",
    });
  });

  it("names the owner chain, instance path and definition sites", () => {
    document.body.innerHTML = `<div id="host"><p ${ATTR}="src/Card.ts:9:5">Hi</p></div>`;
    const host = document.querySelector("#host")!;
    const target = captureAnnotationTarget(
      document.querySelector("p")!,
      resolver(new Map([[host, owner("/App/List[]/Card[c1]", "Card")]]), {
        Card: [{ filePath: "src/Card.ts", lineNumber: 3, columnNumber: 21 }],
        App: [{ filePath: "src/App.ts", lineNumber: 1, columnNumber: 20 }],
      })
    );

    expect(target.source).toMatchObject({
      filePath: "src/Card.ts",
      lineNumber: 9,
      kind: "element",
      componentName: "Card",
    });
    expect(target.componentPath).toEqual(["Card", "List", "App"]);
    expect(target.instancePath).toBe("/App/List[]/Card[c1]");
    expect(target.componentStack).toEqual([
      {
        componentName: "Card",
        definitions: [
          { filePath: "src/Card.ts", lineNumber: 3, columnNumber: 21 },
        ],
      },
      { componentName: "List", definitions: [] },
      {
        componentName: "App",
        definitions: [
          { filePath: "src/App.ts", lineNumber: 1, columnNumber: 20 },
        ],
      },
    ]);
  });

  it("uses an ancestor's call site only when the same instance rendered it", () => {
    document.body.innerHTML = `<section ${ATTR}="src/Outer.ts:2:3"><div id="inner"><span>x</span></div></section>`;
    const section = document.querySelector("section")!;
    const inner = document.querySelector("#inner")!;
    const span = document.querySelector("span")!;

    const same = captureAnnotationTarget(
      span,
      resolver(new Map([[section, owner("/App", "App")]]))
    );
    expect(same.source).toMatchObject({
      filePath: "src/Outer.ts",
      kind: "ancestor-element",
      componentName: "App",
    });

    const other = captureAnnotationTarget(
      span,
      resolver(
        new Map<Element, ComponentOwner>([
          [inner, owner("/App/Field[name]", "Field", 2)],
          [section, owner("/App", "App", 1)],
        ]),
        { App: [{ filePath: "src/App.ts", lineNumber: 5, columnNumber: 20 }] }
      )
    );
    // Field has no recorded definition (a kit component), so the App definition answers.
    expect(other.source).toEqual({
      filePath: "src/App.ts",
      lineNumber: 5,
      columnNumber: 20,
      componentName: "App",
      kind: "component-definition",
    });

    // Without layer A the ancestor is the best evidence left.
    expect(captureAnnotationTarget(span).source).toMatchObject({
      kind: "ancestor-element",
    });
  });

  it("gives no single source for a name several definitions share", () => {
    document.body.innerHTML = `<div id="card"><span>x</span></div>`;
    const card = document.querySelector("#card")!;
    const sites = [
      { filePath: "src/a/Card.ts", lineNumber: 3, columnNumber: 1 },
      { filePath: "src/b/Card.ts", lineNumber: 9, columnNumber: 1 },
    ];
    const target = captureAnnotationTarget(
      document.querySelector("span")!,
      resolver(new Map([[card, owner("/App/Card[]", "Card")]]), { Card: sites })
    );
    expect(target.source).toBeNull();
    expect(target.componentStack[0]).toEqual({
      componentName: "Card",
      definitions: sites,
    });
  });

  it("reads source attributes across shadow roots", () => {
    document.body.innerHTML = `<x-widget ${ATTR}="src/Widget.ts:1:1"></x-widget>`;
    const host = document.querySelector("x-widget")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = "<em>inside</em>";
    const target = captureAnnotationTarget(shadow.querySelector("em")!);
    expect(target.source).toMatchObject({
      filePath: "src/Widget.ts",
      kind: "ancestor-element",
    });
  });

  it("captures the element and its source even if owner lookup throws", () => {
    document.body.innerHTML = `<p ${ATTR}="src/App.ts:4:7">Still here</p>`;
    const target = captureAnnotationTarget(document.querySelector("p")!, {
      ownerOf: () => {
        throw new Error("boom");
      },
      definitionsOf: () => {
        throw new Error("boom");
      },
    });
    expect(target.element.text).toBe("Still here");
    expect(target.source).toEqual({
      filePath: "src/App.ts",
      lineNumber: 4,
      columnNumber: 7,
      componentName: null,
      kind: "element",
    });
    expect(target.componentPath).toEqual([]);
  });
});

describe("DOM helpers", () => {
  it("parses source attributes from the right", () => {
    expect(parseSourceAttribute("C:/repo/src/a:b.ts:12:3")).toEqual({
      filePath: "C:/repo/src/a:b.ts",
      lineNumber: 12,
      columnNumber: 3,
    });
    expect(parseSourceAttribute("src/App.ts")).toBeNull();
    expect(parseSourceAttribute(null)).toBeNull();
  });

  it("trims text and marks the cut", () => {
    expect(trimText("  a \n b  ", 10)).toBe("a b");
    expect(trimText("abcdefghij", 5)).toBe("abcd…");
  });

  it("builds selectors with nth-of-type and test ids", () => {
    document.body.innerHTML = `<ul><li>a</li><li data-testid="second">b</li><li>c</li></ul>`;
    const items = document.querySelectorAll("li");
    expect(getElementSelector(items[0]!)).toBe("body ul li:nth-of-type(1)");
    expect(getElementSelector(items[1]!)).toBe(
      'body ul li[data-testid="second"]'
    );
  });
});
