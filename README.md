# @mikuexe/annotator-effect

Effect UI devtool overlay for source-aware UI annotations. Pick live DOM elements, write notes, then copy an agent-ready Markdown or JSON prompt with the source location of each element.

This is the `effect/ui` counterpart of [@mikuexe/annotator-react](https://github.com/benjaminmodayil/annotator-react). The workflow, output and look are the same. Only source resolution differs: React fiber lookups find nothing in an Effect UI app, so this package reads Effect UI's own instance tree and adds source locations at dev time.

This package is personal tooling for a local-agent UI workflow. It is experimental and follows its maintainer's needs first. It credits [`@effect/ui-devtools`](https://effect.website), whose Pick tool showed how `BrowserHost.instanceAt` maps DOM nodes to component instances.

## Install

Install it in the app as a dev dependency:

```bash
pnpm add -D @mikuexe/annotator-effect
```

To try unreleased changes, build a local checkout and link it instead:

```bash
# in the annotator-effect checkout
pnpm install && pnpm build

# in the app
pnpm add -D link:../annotator-effect
```

Peer dependencies:

- `effect` `~4.2.0`. The range stays on the 4.2 line on purpose: every `effect/ui` module is `@stability unstable`, the Vite plugin mirrors the 4.2 element vocabulary of `h` (`Html.containerTags`, `Html.voidTags`, the SVG tags), and the runtime uses 4.2 inspection APIs and the DevTools hook slot. A new minor version must be checked before the range moves.
- `vite` `^8.0.0`, for the Vite plugin. It parses TypeScript with Vite 8's `this.parse`.

Effect UI requires `strict` and `exactOptionalPropertyTypes` in `tsconfig.json`. Slots in effect/ui 4.2 fail to type-check under TypeScript 6.0.3 (TS2589) and pass under TypeScript 7.0.2.

## Quick start

Add the Vite plugin. Nothing else is needed in `vite dev`:

```ts
// vite.config.ts
import { annotatorEffect } from "@mikuexe/annotator-effect/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [annotatorEffect()],
});
```

Run `vite dev`, press **Alt+A** (Option+A on macOS) or click **Annotate**, click an element, write a note, then click **Collect**. The prompt is on the clipboard.

Picking works like annotator-react:

- Hovering outlines the element and labels it with its component and call site.
- A click picks the element. The page does not receive the click or the press and release around it.
- Hold **Ctrl** (Windows and Linux) or **Cmd** (macOS) and click to add more elements to the same note.
- **Link element** on a saved annotation adds one more element to it.
- Pins mark saved annotations. Hover a pin to preview, edit or delete its note.
- **Escape** closes the open note, then the preview, then the session.
- Turning picking off with the hotkey or **Cancel** discards the session's annotations.

### Plugin options

```ts
type AnnotatorEffectPluginOptions = {
  overlay?: boolean; // default true: inject the client that shows the overlay
  hotkey?: string; // default "alt+a"
  output?: "markdown" | "json" | "both"; // default "markdown"
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left"; // default "bottom-right"
  sourceRoot?: string; // reported paths are relative to this; default: Vite's root
};
```

The plugin applies to `vite dev` only. `vite build`, `vite preview` and Vitest runs are untouched, so production output has no source attributes and no annotator code.

### Runtime options and `onCollect`

The plugin's client calls `Annotator.start` before the app mounts. Call it again from the app to add options that are not serializable, such as `onCollect`. Load it behind `import.meta.env.DEV` so production builds drop it:

```ts
// src/main.ts
if (import.meta.env.DEV) {
  void import("@mikuexe/annotator-effect").then(({ Annotator }) => {
    Annotator.start({
      onCollect: (payload) => console.info("collected", payload),
    });
  });
}
```

```ts
type AnnotatorOptions = {
  enabled?: boolean; // default: true when the plugin's dev client ran, false otherwise
  hotkey?: string; // default "alt+a"
  output?: "markdown" | "json" | "both"; // default "markdown"
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  target?: Document | HTMLIFrameElement | null; // default: document
  onCollect?: (payload: AnnotationCollection) => void; // after the clipboard write succeeds
};
```

The runtime is a no-op outside dev: without the plugin's client, `Annotator.start` and `Annotator.layer` do nothing unless you pass `enabled: true`. That is the opt-in for a build that should keep the annotator.

### Setting it up in code with `Annotator.layer`

Use the layer when the page does not come from Vite's `index.html` (for example, server-rendered HTML), or to keep the setup in the entry module. Pass `annotatorEffect({ overlay: false })` to keep source attributes and the registry without the injected client.

```ts
import { Annotator } from "@mikuexe/annotator-effect";
import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";

BrowserHost.mount(App, {}, document.getElementById("app")!).pipe(
  Layer.provide(Annotator.layer({ enabled: import.meta.env.DEV })),
  Layer.launch,
  Effect.runFork
);
```

The layer provides a numbering `MessageLog` and `BrowserHost.Controllables` to the mount and keeps the overlay mounted while it is built. It reads what it receives: an enabled `MessageLog` passes through, and roots register with the incoming `Controllables` too. To use it with `DevTools.layer`, provide DevTools to the annotator layer, not beside it: `Annotator.layer().pipe(Layer.provide(DevTools.layer()))`. Two layers merged side by side both provide `MessageLog`, and only one wins.

### Same-origin iframes

Pass a same-origin iframe as `target` when the annotator runs in a parent shell and the app runs in the frame. The framed page needs the plugin too: its client registers the frame's roots, and the parent asks it to hide its own overlay. Highlights, pins and popovers are offset into the parent viewport. See `examples/basic/shell.html`.

## Output

Markdown by default. Fields with no data are left out. A real example from `examples/basic`:

```text
Please update the UI based on these source-linked annotations.

Collected at: 2026-12-03T00:41:48.179Z
Domain: 127.0.0.1
Path: /

## Annotation 1

ID: 8399ca58-1b7e-4d61-8da9-607c4a2270d9
Note: Rename this card heading to Inbox.
Source: src/components/Card.ts:6:37 (element call site)
Nearest Effect UI component: App
Effect UI instance path: /App
Component definitions:
- App: src/App.ts:14:20
Element tag: h2
Element HTML: <h2 class="card-title">Notes</h2>
Element text: Notes
Selector: #app main.shell section.card:nth-of-type(1) h2.card-title

## Annotation 2

ID: f0ce5162-57e2-44c2-a334-30fd3a676759
Note: Add a placeholder to the draft input.
Source: src/App.ts:61:40 (element call site)
Nearest Effect UI component: Field
Effect UI owner path: Field › App
Effect UI instance path: /App/Field[draft]
Component definitions:
- Field (definition not recorded: library or untransformed module)
- App: src/App.ts:14:20
Element tag: input
Element HTML: <input class="field-input" data-valid="" id="_1b_App_1b_Field_2j_draft_2l_-control">
Selector: #_1b_App_1b_Field_2j_draft_2l_-control
```

`output: "json"` copies the payload as JSON, and `"both"` appends it to the Markdown under `## JSON Payload`. The payload holds data only, never DOM references:

```ts
type SourceLocation = {
  filePath: string;
  lineNumber: number | null; // 1-based
  columnNumber: number | null; // 1-based
};

type AnnotationSource = SourceLocation & {
  componentName: string | null;
  kind: "element" | "ancestor-element" | "component-definition";
};

type ComponentFrame = {
  componentName: string;
  definitions: SourceLocation[]; // 0: not recorded, 1: exact, 2 or more: shared name
};

type AnnotationTarget = {
  source: AnnotationSource | null;
  componentPath: string[]; // owning component first, root last
  instancePath: string | null; // such as "/App/NoteList[notes]"
  componentStack: ComponentFrame[]; // one per componentPath entry
  element: { tagName: string; text: string; html: string; selector: string };
};

type AnnotationCollection = {
  createdAt: string;
  page: { domain: string; path: string };
  annotations: Array<{ id: string; note: string; targets: AnnotationTarget[] }>;
};
```

## How source resolution works

Effect UI records no source locations, so three layers each add part of the answer. Each one degrades on its own.

| Layer                         | Gives                                                                            | How                                                                                                                                                                               | Precision                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Component lookup           | The owning component, its owner path and the instance path                       | `BrowserHost.instanceAt` over every mounted root. The client takes effect/ui's DevTools hook slot before the app mounts, so each root registers itself and instances are numbered | Exact instance. Slot content belongs to the component that passed it; kit parts belong to the kit component (for example `/App/Field[draft]`) |
| B. Element call sites         | `file:line:col` of the builder that made the element                             | The Vite plugin adds `data-effect-ui-source` to element builders in view code                                                                                                     | Exact line and column of `h.<tag>`, `h.el(…)` or, for a kit component that draws its own element, of the kit call                             |
| C. Component definition sites | `file:line:col` of each owner's `Html.component(…)` / `Component.define(…)` call | The Vite plugin registers each definition by name in a virtual-module registry; the overlay looks names up                                                                        | Exact for unique names. A name several components share is listed with every site and gives no single `Source`                                |

`Source` is the most precise answer available: the picked element's own call site, then the nearest ancestor's call site when the same instance rendered it, then the owning component's definition.

### What the Vite plugin transforms

It parses each module that imports `effect/ui` with Vite's parser, finds the `h` helpers in scope and rewrites only their element builders:

- `view` in `X.make({ view })`, `Def.view(fn)` and `Def.fragment(fn)`, whatever the first parameter is called (`h`, `ui`, `html`).
- Parameters typed `Html.H<M>` or `View.Helper<…>` from `effect/ui`, so helpers in other modules are covered.
- Local functions called with `h` (followed to a fixed point) and `h.lazy(fn, …)`.
- Nested chains, list rows, slot content and builders handed to kit parts, such as `parts.root(h.button)` or `field.control(h.input)`.
- A call that receives `h` and that the plugin cannot see into, such as a kit component or an imported untyped helper, gets its call site on the builder it returns, unless that builder already has one.

`h.div.class(…)` becomes `h.div.attr("data-effect-ui-source", "src/App.ts:12:7").class(…)`. The call form `h.p("text")` becomes `h.p.attr(…).children("text")`, because `.attr` turns the callable shorthand into a plain builder. A bare `h.div` handed on keeps its callable shape through a runtime helper. Positions are taken from the original file; when an earlier plugin changed the code, they are traced back through its source map.

These forms are skipped and fall back to layers A and C: computed members (`h["div"]`), optional calls (`h.div?.(…)`), destructured helpers (`({ div }) => …`), aliases (`const x = h`), and helpers typed with an app-level alias of `Html.H`.

## Coexisting with @effect/ui-devtools

Both tools can run at once. effect/ui's development build reads one window slot, `Symbol.for("effect/ui/devtools")`, when a root mounts, and `DevTools.attach` writes that slot. The annotator turns the slot into an accessor that keeps a DevTools hook written before or after it, registers every root with both, and forwards DevTools' `takeOver` to the DevTools hook. The DevTools launcher also starts at the bottom right, so give the annotator another corner:

```ts
plugins: [annotatorEffect({ position: "bottom-left" }), DevToolsVite.plugin()];
```

## Why the overlay is plain DOM

The overlay renders plain DOM in an open shadow root, driven by an explicit state machine (`src/overlay/machine.ts`). An `effect/ui` overlay was the first choice, but every `effect/ui` mount in the page's window registers with the DevTools hook (`BrowserHost.mountRoot` reads it through `html/internal/hotOn.ts`). An `effect/ui` overlay would then show in the DevTools timeline, in its Pick tool and in this package's own root list. DevTools avoids that by mounting in an iframe, but an iframe cannot draw outlines and pins across the page while passing clicks through everywhere else. The shadow root keeps page styles out, and the overlay is never part of any root.

## Limitations

- Development only by design; production builds carry nothing unless the app opts in.
- Layer A needs the plugin's client (or `Annotator.layer`) to run before the app mounts. Roots mounted earlier are not found.
- `BrowserHost.defineElement` roots do not register with `Controllables`, so custom elements get layers B and C only. Picking reaches inside open shadow roots; a closed shadow root picks its host.
- `effect` must resolve to one copy. Two copies keep two instance registries, and layer A finds nothing.
- Kit and library components are not in the registry, since `node_modules` is not transformed. Their frames say so.
- When another top-layer tool, such as an open DevTools panel, covers the overlay, the overlay raises itself again on each status change; a tool that raises itself later can still cover it.
- A modal dialog opened with `showModal()` makes the rest of the page inert, which can include the overlay's buttons.
- Collect needs clipboard permission; it falls back to a hidden textarea and `execCommand("copy")`, and shows a failure in the panel and a toast.
- The overlay styles its shadow root with an adopted constructed stylesheet and positions through CSSOM, so it runs under a strict `style-src 'self'` with no nonce; adopted stylesheets need Chrome 73+, Firefox 101+, or Safari 16.4+.

## Local example

```bash
pnpm install
pnpm build
pnpm example:dev
```

`examples/basic` has components with a renamed `h`, a helper function that takes `h`, a slotted `Collapsible`, kit `Switch` and `Field` parts, and the DevTools overlay beside the annotator. `/shell.html` annotates the same app through an iframe.

## Development

```bash
pnpm run check:ci # tests, typecheck, lint, build, example build, production-build guard, publint
```

TypeScript 7.0.2 (installed as `typescript-native`) typechecks and builds. TypeScript 6.0.3 stays installed as the engine of typescript-eslint, which does not support 7 yet. Use `pnpm changeset` for user-facing changes.
