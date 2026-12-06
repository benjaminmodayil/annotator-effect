// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountOverlay } from "../src/overlay/overlay.js";
import type {
  OverlayController,
  OverlaySettings,
} from "../src/overlay/overlay.js";
import { overlayStyles } from "../src/overlay/styles.js";
import type { AnnotationCollection } from "../src/types.js";

const ATTR = "data-effect-ui-source";

let overlay: OverlayController | undefined;

function settings(overrides: Partial<OverlaySettings> = {}): OverlaySettings {
  return {
    hotkey: "alt+a",
    output: "markdown",
    position: "bottom-right",
    target: null,
    onCollect: undefined,
    ...overrides,
  };
}

function mount(overrides: Partial<OverlaySettings> = {}) {
  overlay = mountOverlay(document, settings(overrides), () => ({
    ownerOf: (node) =>
      (node as Element).closest?.("#card")
        ? {
            instance: 2,
            path: "/App/Card[]",
            component: "Card",
            rootPath: "/App",
          }
        : undefined,
    definitionsOf: (name) =>
      name === "Card"
        ? [{ filePath: "src/Card.ts", lineNumber: 3, columnNumber: 21 }]
        : [],
  }));
  return overlay;
}

const ui = (selector: string) =>
  overlay!.host.shadowRoot!.querySelector<HTMLElement>(selector);

function press(key: string, init: KeyboardEventInit = {}) {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, ...init })
  );
}

function pointerOver(element: Element) {
  element.dispatchEvent(
    new PointerEvent("pointerover", { bubbles: true, composed: true })
  );
}

function click(element: Element, init: MouseEventInit = {}) {
  element.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    })
  );
}

function typeNote(note: string) {
  const textarea = ui("textarea") as HTMLTextAreaElement;
  textarea.value = note;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  document.body.innerHTML = `
    <main id="app">
      <section id="card"><h2 ${ATTR}="src/Card.ts:9:5">Card title</h2><button id="action">Act</button></section>
      <p id="plain">Plain</p>
    </main>`;
});

afterEach(() => {
  overlay?.destroy();
  overlay = undefined;
  vi.restoreAllMocks();
});

describe("overlay", () => {
  it("toggles picking with the hotkey and the launcher", () => {
    mount();
    expect(ui(".launcher")!.textContent).toBe("Annotate");
    press("å", { altKey: true, code: "KeyA" });
    expect(overlay!.state().status).toBe("picking");
    expect(ui(".launcher")!.getAttribute("aria-pressed")).toBe("true");
    expect(ui('[data-annotator="panel"]')).not.toBeNull();
    click(ui(".launcher")!);
    expect(overlay!.state().status).toBe("idle");
    expect(ui('[data-annotator="panel"]')).toBeNull();
  });

  it("outlines the hovered element with its component and call site", () => {
    mount();
    press("a", { altKey: true, code: "KeyA" });
    pointerOver(document.querySelector("h2")!);
    const box = ui('.box[data-kind="hover"]');
    expect(box).not.toBeNull();
    expect(box!.textContent).toBe("Card · src/Card.ts:9:5");
  });

  it("picks without letting the page see the click, then saves a note", () => {
    mount();
    const pageClicks = vi.fn();
    const pagePresses = vi.fn();
    document.querySelector("#action")!.addEventListener("click", pageClicks);
    document
      .querySelector("#action")!
      .addEventListener("mousedown", pagePresses);

    press("a", { altKey: true, code: "KeyA" });
    document.querySelector("#action")!.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
    click(document.querySelector("#action")!);
    expect(pageClicks).not.toHaveBeenCalled();
    expect(pagePresses).not.toHaveBeenCalled();
    expect(overlay!.state().status).toBe("drafting");
    expect(ui('[data-annotator="draft"] .meta')!.textContent).toBe(
      "src/Card.ts:3:21 · Card › App"
    );

    ui('[data-annotator="save"]')!.click();
    expect(ui('[data-annotator="draft"] .notice')!.textContent).toBe(
      "Add a note before saving this annotation."
    );

    typeNote("Make the action primary");
    ui('[data-annotator="save"]')!.click();
    expect(overlay!.state()).toMatchObject({
      status: "picking",
      annotations: [{ note: "Make the action primary" }],
    });
    expect(ui('[data-annotator="panel"] .note')!.textContent).toBe(
      "Make the action primary"
    );
    expect(
      overlay!.host.shadowRoot!.querySelectorAll('[data-annotator="pin"]')
    ).toHaveLength(1);

    // Picking is over once the session closes: the page gets clicks again.
    press("Escape");
    click(document.querySelector("#action")!);
    expect(pageClicks).toHaveBeenCalledTimes(1);
  });

  it("keeps the overlay out of picking", () => {
    mount();
    press("a", { altKey: true, code: "KeyA" });
    click(ui(".launcher")!);
    expect(overlay!.state().status).toBe("idle");
    press("a", { altKey: true, code: "KeyA" });
    pointerOver(ui('[data-annotator="panel"]')!);
    expect(ui('.box[data-kind="hover"]')).toBeNull();
  });

  it("adds elements to a note with Ctrl or Cmd", () => {
    mount();
    press("a", { altKey: true, code: "KeyA" });
    click(document.querySelector("h2")!);
    click(document.querySelector("#plain")!, { ctrlKey: true });
    expect(ui('[data-annotator="draft"] .meta')!.textContent).toBe(
      "2 elements selected"
    );
    expect(
      overlay!.host.shadowRoot!.querySelectorAll('.box[data-kind="selected"]')
    ).toHaveLength(2);
  });

  it("collects to the clipboard, calls onCollect and ends the session", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const collected: AnnotationCollection[] = [];
    mount({ onCollect: (payload) => collected.push(payload), output: "both" });

    press("a", { altKey: true, code: "KeyA" });
    click(document.querySelector("h2")!);
    typeNote("Bigger title");
    ui('[data-annotator="save"]')!.click();
    ui('[data-annotator="collect"]')!.click();
    expect(overlay!.state().status).toBe("collecting");
    await vi.waitFor(() => expect(overlay!.state().status).toBe("idle"));

    const text = writeText.mock.calls[0]![0];
    expect(text).toContain("Note: Bigger title");
    expect(text).toContain("Source: src/Card.ts:9:5 (element call site)");
    expect(text).toContain("Nearest Effect UI component: Card");
    expect(text).toContain("## JSON Payload");
    expect(collected).toHaveLength(1);
    expect(collected[0]!.annotations[0]!.targets[0]!.source).toMatchObject({
      filePath: "src/Card.ts",
      lineNumber: 9,
    });
    expect(ui('[data-annotator="toast"]')!.textContent).toContain(
      "Annotations copied"
    );
  });

  it("falls back to a hidden textarea and shows a failed copy", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    const execCommand = vi.fn(() => false);
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: execCommand,
    });
    mount();

    press("a", { altKey: true, code: "KeyA" });
    click(document.querySelector("#plain")!);
    typeNote("x");
    ui('[data-annotator="save"]')!.click();
    ui('[data-annotator="collect"]')!.click();
    await vi.waitFor(() => expect(overlay!.state().status).toBe("picking"));

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
    expect(overlay!.state()).toMatchObject({
      notice: "Clipboard copy failed.",
    });
    expect(ui('[data-annotator="panel"] .notice')!.textContent).toBe(
      "Clipboard copy failed."
    );
    expect(ui('[data-annotator="toast"]')!.textContent).toContain(
      "Copy failed"
    );
  });

  it("disables Collect while a note is open", () => {
    mount();
    press("a", { altKey: true, code: "KeyA" });
    click(document.querySelector("h2")!);
    typeNote("one");
    ui('[data-annotator="save"]')!.click();
    click(document.querySelector("#plain")!);
    expect(
      (ui('[data-annotator="collect"]') as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("removes itself and its listeners on destroy", () => {
    const controller = mount();
    press("a", { altKey: true, code: "KeyA" });
    controller.destroy();
    overlay = undefined;
    expect(document.querySelector("[data-mikuexe-annotator-root]")).toBeNull();
    const pageClicks = vi.fn();
    document.querySelector("#action")!.addEventListener("click", pageClicks);
    click(document.querySelector("#action")!);
    expect(pageClicks).toHaveBeenCalledTimes(1);
  });
});

describe("overlay position", () => {
  it("marks the host with the chosen corner and follows updates", () => {
    const controller = mount({ position: "bottom-left" });
    expect(controller.host.getAttribute("data-position")).toBe("bottom-left");
    controller.update(settings({ position: "top-right" }));
    expect(controller.host.getAttribute("data-position")).toBe("top-right");
  });
});

/**
 * Records each inline style that `style-src 'self'` would block: a `style`
 * attribute written as a string. CSSOM writes such as `node.style.top` are
 * allowed. The DOM reflects them into the `style` attribute too, and
 * happy-dom does that through `setAttribute` inside `setProperty`, so writes
 * made there are not recorded.
 */
function recordBlockedInlineStyles(): string[] {
  const blocked: string[] = [];
  let cssomDepth = 0;
  const setProperty = CSSStyleDeclaration.prototype.setProperty;
  vi.spyOn(CSSStyleDeclaration.prototype, "setProperty").mockImplementation(
    function (this: CSSStyleDeclaration, ...args) {
      cssomDepth += 1;
      try {
        setProperty.apply(this, args);
      } finally {
        cssomDepth -= 1;
      }
    }
  );
  const setAttribute = Element.prototype.setAttribute;
  vi.spyOn(Element.prototype, "setAttribute").mockImplementation(function (
    this: Element,
    name,
    value
  ) {
    if (name.toLowerCase() === "style" && cssomDepth === 0) {
      blocked.push(value);
    }
    setAttribute.call(this, name, value);
  });
  return blocked;
}

function placeElement(
  element: Element,
  rect: { top: number; left: number; width: number; height: number }
) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(rect.left, rect.top, rect.width, rect.height)
  );
}

const positionOf = (selector: string) => {
  const node = ui(selector)!;
  return { top: node.style.top, left: node.style.left };
};

describe("overlay under a strict style-src", () => {
  it("styles the shadow root with one adopted sheet and no <style> element", () => {
    mount();
    const shadow = overlay!.host.shadowRoot!;
    const expected = new CSSStyleSheet();
    expected.replaceSync(overlayStyles);

    expect(shadow.querySelectorAll("style")).toHaveLength(0);
    expect(shadow.adoptedStyleSheets).toHaveLength(1);
    const rules = [...shadow.adoptedStyleSheets[0]!.cssRules].map(
      (rule) => rule.cssText
    );
    expect(rules.length).toBeGreaterThan(0);
    expect(rules).toEqual([...expected.cssRules].map((rule) => rule.cssText));
  });

  it("positions the note and preview dialogs through CSSOM, not a style attribute", () => {
    const blocked = recordBlockedInlineStyles();
    const title = document.querySelector("h2")!;
    placeElement(title, { top: 100, left: 40, width: 200, height: 30 });
    mount();

    press("a", { altKey: true, code: "KeyA" });
    click(title);
    expect(positionOf('[data-annotator="draft"]')).toEqual({
      top: "138px",
      left: "40px",
    });

    typeNote("Bigger title");
    ui('[data-annotator="save"]')!.click();
    ui('[data-annotator="pin"]')!.click();
    expect(positionOf('[data-annotator="preview"]')).toEqual({
      top: "138px",
      left: "40px",
    });
    expect(blocked).toEqual([]);
  });

  it("moves an open dialog on re-render without writing a style attribute", () => {
    const blocked = recordBlockedInlineStyles();
    const title = document.querySelector("h2")!;
    placeElement(title, { top: 100, left: 40, width: 200, height: 30 });
    mount();

    press("a", { altKey: true, code: "KeyA" });
    click(title);
    const draft = ui('[data-annotator="draft"]');
    placeElement(title, { top: 300, left: 120, width: 200, height: 30 });
    typeNote("Bigger title");
    expect(ui('[data-annotator="draft"]')).toBe(draft);
    expect(positionOf('[data-annotator="draft"]')).toEqual({
      top: "338px",
      left: "120px",
    });

    ui('[data-annotator="save"]')!.click();
    ui('[data-annotator="pin"]')!.click();
    const preview = ui('[data-annotator="preview"]');
    placeElement(title, { top: 200, left: 60, width: 200, height: 30 });
    pointerOver(document.querySelector("#plain")!);
    expect(ui('[data-annotator="preview"]')).toBe(preview);
    expect(positionOf('[data-annotator="preview"]')).toEqual({
      top: "238px",
      left: "60px",
    });
    expect(blocked).toEqual([]);
  });

  it("sizes hover and selection outlines through CSSOM", () => {
    const blocked = recordBlockedInlineStyles();
    const title = document.querySelector("h2")!;
    placeElement(title, { top: 100, left: 40, width: 200, height: 30 });
    mount();

    press("a", { altKey: true, code: "KeyA" });
    pointerOver(title);
    click(title);
    for (const kind of ["hover", "selected"]) {
      const box = ui(`.box[data-kind="${kind}"]`)!;
      expect({
        top: box.style.top,
        left: box.style.left,
        width: box.style.width,
        height: box.style.height,
      }).toEqual({
        top: "100px",
        left: "40px",
        width: "200px",
        height: "30px",
      });
    }
    expect(blocked).toEqual([]);
  });
});
