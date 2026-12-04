import { describe, expect, it } from "vitest";

import { formatAnnotationCollection, formatMarkdown } from "../src/format.js";
import type { AnnotationCollection } from "../src/types.js";

const collection: AnnotationCollection = {
  createdAt: "2026-12-02T00:00:00.000Z",
  page: { domain: "localhost", path: "/notes" },
  annotations: [
    {
      id: "ann-1",
      note: "Make this CTA full width.",
      targets: [
        {
          source: {
            filePath: "src/App.ts",
            lineNumber: 42,
            columnNumber: 7,
            componentName: "ActionButton",
            kind: "element",
          },
          componentPath: ["ActionButton", "HeroSection", "App"],
          instancePath: "/App/HeroSection[]/ActionButton[]",
          componentStack: [
            {
              componentName: "ActionButton",
              definitions: [
                { filePath: "src/App.ts", lineNumber: 30, columnNumber: 3 },
              ],
            },
            {
              componentName: "HeroSection",
              definitions: [
                {
                  filePath: "src/a/HeroSection.ts",
                  lineNumber: 1,
                  columnNumber: 1,
                },
                {
                  filePath: "src/b/HeroSection.ts",
                  lineNumber: 2,
                  columnNumber: 1,
                },
              ],
            },
            { componentName: "App", definitions: [] },
          ],
          element: {
            tagName: "button",
            text: "Start",
            html: '<button class="cta">Start</button>',
            selector: "#root button.cta",
          },
        },
      ],
    },
    {
      id: "ann-2",
      note: "",
      targets: [
        {
          source: null,
          componentPath: [],
          instancePath: null,
          componentStack: [],
          element: { tagName: "p", text: "", html: "", selector: "" },
        },
        {
          source: {
            filePath: "src/Card.ts",
            lineNumber: 3,
            columnNumber: 21,
            componentName: "Card",
            kind: "component-definition",
          },
          componentPath: ["Card"],
          instancePath: "/Card",
          componentStack: [
            {
              componentName: "Card",
              definitions: [
                { filePath: "src/Card.ts", lineNumber: 3, columnNumber: 21 },
              ],
            },
          ],
          element: {
            tagName: "div",
            text: "x",
            html: "<div>x</div>",
            selector: "div",
          },
        },
      ],
    },
  ],
};

describe("formatMarkdown", () => {
  it("writes source-linked annotations with Effect UI labels", () => {
    expect(formatMarkdown(collection))
      .toBe(`Please update the UI based on these source-linked annotations.

Collected at: 2026-12-02T00:00:00.000Z
Domain: localhost
Path: /notes

## Annotation 1

ID: ann-1
Note: Make this CTA full width.
Source: src/App.ts:42:7 (element call site)
Nearest Effect UI component: ActionButton
Effect UI owner path: ActionButton › HeroSection › App
Effect UI instance path: /App/HeroSection[]/ActionButton[]
Component definitions:
- ActionButton: src/App.ts:30:3
- HeroSection: ambiguous, 2 components share this name: src/a/HeroSection.ts:1:1, src/b/HeroSection.ts:2:1
- App (definition not recorded: library or untransformed module)
Element tag: button
Element HTML: <button class="cta">Start</button>
Element text: Start
Selector: #root button.cta

## Annotation 2

ID: ann-2
Note: (no note provided)
Target 1 Element tag: p
Target 2 Source: src/Card.ts:3:21 (component definition)
Target 2 Nearest Effect UI component: Card
Target 2 Effect UI instance path: /Card
Target 2 Component definitions:
- Card: src/Card.ts:3:21
Target 2 Element tag: div
Target 2 Element HTML: <div>x</div>
Target 2 Element text: x
Target 2 Selector: div`);
  });

  it("says when nothing was collected", () => {
    expect(formatMarkdown({ ...collection, annotations: [] })).toContain(
      "No annotations were collected."
    );
  });
});

describe("formatAnnotationCollection", () => {
  it("writes JSON, Markdown or both", () => {
    expect(JSON.parse(formatAnnotationCollection(collection, "json"))).toEqual(
      collection
    );
    const annotation =
      "## Annotation 1\n\nID: ann-1\nNote: Make this CTA full width.";
    expect(formatAnnotationCollection(collection)).toContain(annotation);
    const both = formatAnnotationCollection(collection, "both");
    expect(both.split("## JSON Payload")[0]).toContain(annotation);
    expect(both).toContain("## JSON Payload\n\n```json\n");
    expect(
      JSON.parse(both.split("```json\n")[1]!.replace(/\n```$/, ""))
    ).toEqual(collection);
  });
});
