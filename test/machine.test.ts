import { describe, expect, it } from "vitest";

import {
  EMPTY_NOTE_NOTICE,
  NOTHING_TO_COLLECT_NOTICE,
  initialOverlayState,
  transition,
} from "../src/overlay/machine.js";
import type {
  OverlayEvent,
  OverlayEventType,
  OverlayState,
  OverlayStatus,
  PickedTarget,
} from "../src/overlay/machine.js";
import type { AnnotationTarget } from "../src/types.js";

const data = (selector: string): AnnotationTarget => ({
  source: null,
  componentPath: [],
  instancePath: null,
  componentStack: [],
  element: { tagName: "div", text: "", html: "", selector },
});

// The machine only compares elements by identity, so plain objects stand in.
const element = (name: string) => ({ name }) as unknown as Element;
const target = (name: string): PickedTarget => ({
  element: element(name),
  frame: null,
  data: data(name),
});

function run(state: OverlayState, ...events: OverlayEvent[]): OverlayState {
  return events.reduce((current, event) => {
    const result = transition(current, event);
    if (!result.accepted) {
      throw new Error(`rejected: ${result.rejection}`);
    }
    return result.state;
  }, state);
}

const a = target("a");
const b = target("b");
const picking = run(initialOverlayState, { type: "Toggled" });
const drafting = run(picking, { type: "Picked", target: a, extend: false });
const withOne = run(
  drafting,
  { type: "EditedNote", note: "  Make it bigger  " },
  { type: "SavedDraft", id: "one" }
);
const linking = run(withOne, { type: "StartedLinking", id: "one" });
const collecting = run(withOne, { type: "RequestedCollect" });

const states: Record<OverlayStatus, OverlayState> = {
  idle: initialOverlayState,
  picking: withOne,
  drafting: run(withOne, { type: "Picked", target: b, extend: false }),
  linking,
  collecting,
};

const sampleEvents: Record<OverlayEventType, OverlayEvent> = {
  Toggled: { type: "Toggled" },
  Cancelled: { type: "Cancelled" },
  PressedEscape: { type: "PressedEscape" },
  Hovered: { type: "Hovered", target: { element: element("h"), frame: null } },
  Picked: { type: "Picked", target: target("c"), extend: false },
  EditedNote: { type: "EditedNote", note: "x" },
  SavedDraft: { type: "SavedDraft", id: "two" },
  CancelledDraft: { type: "CancelledDraft" },
  PreviewedAnnotation: { type: "PreviewedAnnotation", id: "one" },
  ClosedPreview: { type: "ClosedPreview" },
  EditedAnnotation: { type: "EditedAnnotation", id: "one" },
  DeletedAnnotation: { type: "DeletedAnnotation", id: "one" },
  StartedLinking: { type: "StartedLinking", id: "one" },
  RequestedCollect: { type: "RequestedCollect" },
  SucceededCollect: { type: "SucceededCollect" },
  FailedCollect: { type: "FailedCollect", reason: "denied" },
};

// Every pair the machine must refuse, named by the requirements: page input
// outside a session, draft events outside a draft, collect results outside a
// collect, and anything but a collect result while collecting.
const rejected: Record<OverlayStatus, OverlayEventType[]> = {
  idle: [
    "Cancelled",
    "PressedEscape",
    "Hovered",
    "Picked",
    "EditedNote",
    "SavedDraft",
    "CancelledDraft",
    "PreviewedAnnotation",
    "ClosedPreview",
    "EditedAnnotation",
    "DeletedAnnotation",
    "StartedLinking",
    "RequestedCollect",
    "SucceededCollect",
    "FailedCollect",
  ],
  picking: [
    "EditedNote",
    "SavedDraft",
    "CancelledDraft",
    "ClosedPreview",
    "SucceededCollect",
    "FailedCollect",
  ],
  drafting: [
    "PreviewedAnnotation",
    "ClosedPreview",
    "EditedAnnotation",
    "StartedLinking",
    "RequestedCollect",
    "SucceededCollect",
    "FailedCollect",
  ],
  linking: [
    "EditedNote",
    "SavedDraft",
    "CancelledDraft",
    "PreviewedAnnotation",
    "ClosedPreview",
    "EditedAnnotation",
    "StartedLinking",
    "RequestedCollect",
    "SucceededCollect",
    "FailedCollect",
  ],
  collecting: [
    "Toggled",
    "Cancelled",
    "PressedEscape",
    "Hovered",
    "Picked",
    "EditedNote",
    "SavedDraft",
    "CancelledDraft",
    "PreviewedAnnotation",
    "ClosedPreview",
    "EditedAnnotation",
    "DeletedAnnotation",
    "StartedLinking",
    "RequestedCollect",
  ],
};

describe("overlay state machine", () => {
  describe("rejected events", () => {
    for (const [status, types] of Object.entries(rejected) as [
      OverlayStatus,
      OverlayEventType[],
    ][]) {
      for (const type of types) {
        it(`rejects ${type} while ${status} and keeps the state`, () => {
          const state = states[status];
          const result = transition(state, sampleEvents[type]);
          expect(result).toEqual({
            accepted: false,
            state,
            rejection: `${type} while ${status}`,
          });
          expect(result.state).toBe(state);
        });
      }
    }

    it("accepts every pair not listed as rejected", () => {
      for (const status of Object.keys(states) as OverlayStatus[]) {
        for (const type of Object.keys(sampleEvents) as OverlayEventType[]) {
          if (rejected[status].includes(type)) {
            continue;
          }
          expect(
            transition(states[status], sampleEvents[type]).accepted,
            `${type} while ${status}`
          ).toBe(true);
        }
      }
    });

    it("rejects events that name an unknown annotation", () => {
      for (const type of [
        "PreviewedAnnotation",
        "EditedAnnotation",
        "DeletedAnnotation",
        "StartedLinking",
      ] as const) {
        expect(transition(withOne, { type, id: "missing" }).accepted).toBe(
          false
        );
      }
    });
  });

  it("toggles a session on and off, discarding its annotations", () => {
    expect(run(initialOverlayState, { type: "Toggled" })).toEqual({
      status: "picking",
      annotations: [],
      notice: null,
      hovered: null,
      previewId: null,
    });
    expect(run(withOne, { type: "Toggled" })).toEqual({ status: "idle" });
    expect(run(withOne, { type: "Cancelled" })).toEqual({ status: "idle" });
  });

  it("tracks the hovered element while picking, drafting and linking", () => {
    const hovered = { element: element("h"), frame: null };
    for (const state of [withOne, states.drafting, linking]) {
      const next = run(state, { type: "Hovered", target: hovered });
      expect("hovered" in next && next.hovered).toBe(hovered);
    }
    const same = run(withOne, { type: "Hovered", target: hovered });
    expect(transition(same, { type: "Hovered", target: hovered }).state).toBe(
      same
    );
  });

  it("opens a draft on pick and saves a trimmed note", () => {
    const draft = run(picking, { type: "Picked", target: a, extend: false });
    expect(draft.status).toBe("drafting");
    const result = run(
      draft,
      { type: "EditedNote", note: "  Make it bigger  " },
      { type: "SavedDraft", id: "one" }
    );
    expect(result).toMatchObject({
      status: "picking",
      annotations: [{ id: "one", note: "Make it bigger", targets: [a] }],
    });
  });

  it("refuses to save an empty note with a visible notice", () => {
    const next = run(
      drafting,
      { type: "EditedNote", note: "   " },
      { type: "SavedDraft", id: "x" }
    );
    expect(next).toMatchObject({
      status: "drafting",
      notice: EMPTY_NOTE_NOTICE,
    });
  });

  it("extends a draft with Ctrl or Cmd and replaces it otherwise", () => {
    const extended = run(drafting, { type: "Picked", target: b, extend: true });
    expect(extended.status === "drafting" && extended.draft.targets).toEqual([
      a,
      b,
    ]);
    const again = run(extended, { type: "Picked", target: b, extend: true });
    expect(again).toBe(extended);
    const replaced = run(extended, {
      type: "Picked",
      target: b,
      extend: false,
    });
    expect(replaced.status === "drafting" && replaced.draft).toEqual({
      targets: [b],
      note: "",
      editingId: null,
    });
  });

  it("edits an annotation in place", () => {
    const editing = run(withOne, { type: "EditedAnnotation", id: "one" });
    expect(editing).toMatchObject({
      status: "drafting",
      draft: { editingId: "one", note: "Make it bigger" },
    });
    // An edit keeps its targets even with Ctrl held: it replaces the draft.
    const updated = run(
      editing,
      { type: "EditedNote", note: "Smaller" },
      { type: "SavedDraft", id: "ignored" }
    );
    expect(updated).toMatchObject({
      status: "picking",
      annotations: [{ id: "one", note: "Smaller" }],
    });
  });

  it("cancels a draft with Escape or Cancel and closes the session with Escape", () => {
    expect(run(drafting, { type: "PressedEscape" }).status).toBe("picking");
    expect(run(drafting, { type: "CancelledDraft" }).status).toBe("picking");
    const previewed = run(withOne, { type: "PreviewedAnnotation", id: "one" });
    expect(run(previewed, { type: "PressedEscape" })).toMatchObject({
      status: "picking",
      previewId: null,
    });
    expect(run(withOne, { type: "PressedEscape" })).toEqual({ status: "idle" });
  });

  it("previews idempotently and closes the preview", () => {
    const previewed = run(withOne, { type: "PreviewedAnnotation", id: "one" });
    expect(previewed).toMatchObject({ previewId: "one" });
    expect(
      transition(previewed, { type: "PreviewedAnnotation", id: "one" }).state
    ).toBe(previewed);
    expect(run(previewed, { type: "ClosedPreview" })).toMatchObject({
      previewId: null,
    });
  });

  it("links one more element to an annotation", () => {
    const linked = run(linking, { type: "Picked", target: b, extend: false });
    expect(linked).toMatchObject({
      status: "picking",
      annotations: [{ id: "one", targets: [a, b] }],
    });
    const twice = run(
      linked,
      { type: "StartedLinking", id: "one" },
      { type: "Picked", target: b, extend: false }
    );
    expect(twice.status === "picking" && twice.annotations[0]?.targets).toEqual(
      [a, b]
    );
    expect(run(linking, { type: "PressedEscape" }).status).toBe("picking");
  });

  it("deletes annotations and leaves a draft or link that pointed at them", () => {
    expect(
      run(withOne, { type: "DeletedAnnotation", id: "one" })
    ).toMatchObject({ annotations: [] });
    const editing = run(withOne, { type: "EditedAnnotation", id: "one" });
    expect(
      run(editing, { type: "DeletedAnnotation", id: "one" })
    ).toMatchObject({ status: "picking", annotations: [] });
    expect(
      run(linking, { type: "DeletedAnnotation", id: "one" })
    ).toMatchObject({ status: "picking", annotations: [] });
  });

  it("collects only with annotations, then ends or reports the failure", () => {
    expect(run(picking, { type: "RequestedCollect" })).toMatchObject({
      status: "picking",
      notice: NOTHING_TO_COLLECT_NOTICE,
    });
    expect(collecting).toMatchObject({
      status: "collecting",
      annotations: [{ id: "one" }],
    });
    expect(run(collecting, { type: "SucceededCollect" })).toEqual({
      status: "idle",
    });
    expect(
      run(collecting, { type: "FailedCollect", reason: "denied" })
    ).toMatchObject({
      status: "picking",
      notice: "denied",
      annotations: [{ id: "one" }],
    });
  });

  it("keeps session invariants over random event sequences", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const types = Object.keys(sampleEvents) as OverlayEventType[];
    const violations: string[] = [];
    const visited = new Set<OverlayStatus>();
    const seeded = run(
      drafting,
      { type: "EditedNote", note: "A saved annotation" },
      { type: "SavedDraft", id: "seed" }
    );
    for (let runIndex = 0; runIndex < 200; runIndex++) {
      let state: OverlayState =
        runIndex % 2 === 0 ? initialOverlayState : seeded;
      for (let step = 0; step < 40; step++) {
        const type = types[Math.floor(random() * types.length)]!;
        const sample = sampleEvents[type];
        const annotation =
          state.status === "idle" ? undefined : state.annotations[0];
        const event: OverlayEvent =
          type === "Picked"
            ? {
                type,
                target: target(String(Math.floor(random() * 3))),
                extend: random() > 0.5,
              }
            : type === "SavedDraft"
              ? { type, id: `id-${runIndex}-${step}` }
              : "id" in sample && annotation
                ? { ...sample, id: annotation.id }
                : sample;
        state = transition(state, event).state;
        visited.add(state.status);
        violations.push(...invariantViolations(state));
      }
    }
    expect(violations).toEqual([]);
    expect([...visited].sort()).toEqual([
      "collecting",
      "drafting",
      "idle",
      "linking",
      "picking",
    ]);
  });
});

/** What must hold in every reachable state, as readable failures. */
function invariantViolations(state: OverlayState): string[] {
  if (state.status === "idle") {
    return Object.keys(state).length === 1 ? [] : ["idle carries session data"];
  }
  const failures: string[] = [];
  const ids = state.annotations.map((annotation) => annotation.id);
  if (new Set(ids).size !== ids.length) {
    failures.push(`duplicate ids ${ids.join(",")}`);
  }
  for (const annotation of state.annotations) {
    if (annotation.note === "" || annotation.note.trim() !== annotation.note) {
      failures.push(`untrimmed or empty note "${annotation.note}"`);
    }
    if (annotation.targets.length === 0) {
      failures.push(`annotation ${annotation.id} without targets`);
    }
  }
  if (state.status === "linking" && !ids.includes(state.annotationId)) {
    failures.push("linking an unknown annotation");
  }
  if (
    state.status === "picking" &&
    state.previewId !== null &&
    !ids.includes(state.previewId)
  ) {
    failures.push("previewing an unknown annotation");
  }
  if (state.status === "collecting" && ids.length === 0) {
    failures.push("collecting nothing");
  }
  return failures;
}
