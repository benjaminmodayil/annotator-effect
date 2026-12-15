import type { AnnotationTarget } from "../types.js";

/**
 * The overlay's lifecycle as an explicit state machine.
 *
 * `transition` is the only function that changes the status. The table
 * below lists, for every state, every event: either the handler that
 * produces the next state or `reject`, which leaves the state as it is and
 * names the rejected pair. The table is typed as total, so adding a state or
 * an event does not compile until each pair is decided.
 */

/** A picked element and what capture resolved for it. */
export type PickedTarget = {
  readonly element: Element;
  /** The iframe the element lives in, or `null` for the host document. */
  readonly frame: HTMLIFrameElement | null;
  readonly data: AnnotationTarget;
};

/** An element under the pointer while picking. */
export type HoverTarget = {
  readonly element: Element;
  readonly frame: HTMLIFrameElement | null;
};

export type StoredAnnotation = {
  readonly id: string;
  readonly note: string;
  readonly targets: readonly PickedTarget[];
};

export type Draft = {
  readonly targets: readonly PickedTarget[];
  readonly note: string;
  /** The annotation being edited, or `null` for a new one. */
  readonly editingId: string | null;
};

type Session = {
  readonly annotations: readonly StoredAnnotation[];
  /** A message for the user, such as a failed copy. */
  readonly notice: string | null;
};

export type OverlayState =
  | { readonly status: "idle" }
  | (Session & {
      readonly status: "picking";
      readonly hovered: HoverTarget | null;
      readonly previewId: string | null;
    })
  | (Session & {
      readonly status: "drafting";
      readonly hovered: HoverTarget | null;
      readonly draft: Draft;
    })
  | (Session & {
      readonly status: "linking";
      readonly hovered: HoverTarget | null;
      readonly annotationId: string;
    })
  | (Session & { readonly status: "collecting" });

export type OverlayStatus = OverlayState["status"];

export type OverlayEvent =
  /** The hotkey or the floating button. */
  | { readonly type: "Toggled" }
  /** The panel's Cancel button. */
  | { readonly type: "Cancelled" }
  | { readonly type: "PressedEscape" }
  | { readonly type: "Hovered"; readonly target: HoverTarget | null }
  /** A click on a page element. `extend` is Ctrl or Cmd held. */
  | {
      readonly type: "Picked";
      readonly target: PickedTarget;
      readonly extend: boolean;
    }
  | { readonly type: "EditedNote"; readonly note: string }
  /** `id` names a new annotation; an edited one keeps its own. */
  | { readonly type: "SavedDraft"; readonly id: string }
  | { readonly type: "CancelledDraft" }
  | { readonly type: "PreviewedAnnotation"; readonly id: string }
  | { readonly type: "ClosedPreview" }
  | { readonly type: "EditedAnnotation"; readonly id: string }
  | { readonly type: "DeletedAnnotation"; readonly id: string }
  | { readonly type: "StartedLinking"; readonly id: string }
  | { readonly type: "RequestedCollect" }
  | { readonly type: "SucceededCollect" }
  | { readonly type: "FailedCollect"; readonly reason: string };

export type OverlayEventType = OverlayEvent["type"];

export type Transition =
  | { readonly accepted: true; readonly state: OverlayState }
  | {
      readonly accepted: false;
      readonly state: OverlayState;
      /** Such as `"Picked while idle"`. */
      readonly rejection: string;
    };

export const initialOverlayState: OverlayState = { status: "idle" };

export const EMPTY_NOTE_NOTICE = "Add a note before saving this annotation.";
export const NOTHING_TO_COLLECT_NOTICE = "Add an annotation before collecting.";

type StateOf<S extends OverlayStatus> = Extract<OverlayState, { status: S }>;
type EventOf<E extends OverlayEventType> = Extract<OverlayEvent, { type: E }>;

/** A handler may still refuse an event whose payload doesn't fit, such as an unknown id. */
type Handler<S extends OverlayStatus, E extends OverlayEventType> = (
  state: StateOf<S>,
  event: EventOf<E>
) => OverlayState | typeof reject;

const reject = "reject" as const;

type TransitionTable = {
  readonly [S in OverlayStatus]: {
    readonly [E in OverlayEventType]: Handler<S, E> | typeof reject;
  };
};

const idle: StateOf<"idle"> = { status: "idle" };

function picking(
  session: Session,
  hovered: HoverTarget | null = null
): StateOf<"picking"> {
  return {
    status: "picking",
    annotations: session.annotations,
    notice: session.notice,
    hovered,
    previewId: null,
  };
}

const startSession = (): StateOf<"picking"> =>
  picking({ annotations: [], notice: null });

const withHover = <S extends StateOf<"picking" | "drafting" | "linking">>(
  state: S,
  hovered: HoverTarget | null
): S => (state.hovered === hovered ? state : { ...state, hovered });

const newDraft = (
  session: Session,
  hovered: HoverTarget | null,
  target: PickedTarget
): StateOf<"drafting"> => ({
  status: "drafting",
  annotations: session.annotations,
  notice: null,
  hovered,
  draft: { targets: [target], note: "", editingId: null },
});

const findAnnotation = (session: Session, id: string) =>
  session.annotations.find((annotation) => annotation.id === id);

const withoutAnnotation = (session: Session, id: string) =>
  session.annotations.filter((annotation) => annotation.id !== id);

const linkTarget = (
  annotation: StoredAnnotation,
  target: PickedTarget
): StoredAnnotation =>
  annotation.targets.some((entry) => entry.element === target.element)
    ? annotation
    : { ...annotation, targets: [...annotation.targets, target] };

const dismissTransitions = {
  Toggled: () => idle,
  Cancelled: () => idle,
  PressedEscape: (state: StateOf<"drafting" | "linking">) =>
    picking(state, state.hovered),
};

const table: TransitionTable = {
  idle: {
    Toggled: () => startSession(),
    Cancelled: reject,
    PressedEscape: reject,
    Hovered: reject,
    Picked: reject,
    EditedNote: reject,
    SavedDraft: reject,
    CancelledDraft: reject,
    PreviewedAnnotation: reject,
    ClosedPreview: reject,
    EditedAnnotation: reject,
    DeletedAnnotation: reject,
    StartedLinking: reject,
    RequestedCollect: reject,
    SucceededCollect: reject,
    FailedCollect: reject,
  },
  picking: {
    Toggled: () => idle,
    Cancelled: () => idle,
    PressedEscape: (state) =>
      state.previewId === null ? idle : { ...state, previewId: null },
    Hovered: (state, event) => withHover(state, event.target),
    Picked: (state, event) => newDraft(state, state.hovered, event.target),
    EditedNote: reject,
    SavedDraft: reject,
    CancelledDraft: reject,
    PreviewedAnnotation: (state, event) => {
      if (!findAnnotation(state, event.id)) {
        return reject;
      }
      return state.previewId === event.id
        ? state
        : { ...state, previewId: event.id };
    },
    ClosedPreview: (state) =>
      state.previewId === null ? reject : { ...state, previewId: null },
    EditedAnnotation: (state, event) => {
      const annotation = findAnnotation(state, event.id);
      return annotation
        ? {
            status: "drafting",
            annotations: state.annotations,
            notice: null,
            hovered: state.hovered,
            draft: {
              targets: annotation.targets,
              note: annotation.note,
              editingId: annotation.id,
            },
          }
        : reject;
    },
    DeletedAnnotation: (state, event) =>
      findAnnotation(state, event.id)
        ? {
            ...state,
            annotations: withoutAnnotation(state, event.id),
            previewId: state.previewId === event.id ? null : state.previewId,
          }
        : reject,
    StartedLinking: (state, event) =>
      findAnnotation(state, event.id)
        ? {
            status: "linking",
            annotations: state.annotations,
            notice: null,
            hovered: state.hovered,
            annotationId: event.id,
          }
        : reject,
    RequestedCollect: (state) =>
      state.annotations.length === 0
        ? { ...state, notice: NOTHING_TO_COLLECT_NOTICE }
        : {
            status: "collecting",
            annotations: state.annotations,
            notice: null,
          },
    SucceededCollect: reject,
    FailedCollect: reject,
  },
  drafting: {
    ...dismissTransitions,
    Hovered: (state, event) => withHover(state, event.target),
    Picked: (state, event) => {
      const { draft } = state;
      if (!event.extend || draft.editingId !== null) {
        return newDraft(state, state.hovered, event.target);
      }

      return draft.targets.some(
        (entry) => entry.element === event.target.element
      )
        ? state
        : {
            ...state,
            draft: { ...draft, targets: [...draft.targets, event.target] },
          };
    },
    EditedNote: (state, event) =>
      state.draft.note === event.note
        ? state
        : { ...state, draft: { ...state.draft, note: event.note } },
    SavedDraft: (state, event) => {
      const note = state.draft.note.trim();
      if (!note) {
        return { ...state, notice: EMPTY_NOTE_NOTICE };
      }

      const { editingId, targets } = state.draft;
      const saved: StoredAnnotation = {
        id: editingId ?? event.id,
        note,
        targets,
      };
      const editedExists =
        editingId !== null && findAnnotation(state, editingId) !== undefined;

      return picking(
        {
          annotations: editedExists
            ? state.annotations.map((annotation) =>
                annotation.id === editingId ? saved : annotation
              )
            : [...state.annotations, saved],
          notice: null,
        },
        state.hovered
      );
    },
    CancelledDraft: (state) =>
      picking({ ...state, notice: null }, state.hovered),
    PreviewedAnnotation: reject,
    ClosedPreview: reject,
    EditedAnnotation: reject,
    DeletedAnnotation: (state, event) => {
      if (!findAnnotation(state, event.id)) {
        return reject;
      }

      const annotations = withoutAnnotation(state, event.id);
      return state.draft.editingId === event.id
        ? picking({ annotations, notice: null }, state.hovered)
        : { ...state, annotations };
    },
    StartedLinking: reject,
    RequestedCollect: reject,
    SucceededCollect: reject,
    FailedCollect: reject,
  },
  linking: {
    ...dismissTransitions,
    Hovered: (state, event) => withHover(state, event.target),
    Picked: (state, event) =>
      picking(
        {
          annotations: state.annotations.map((annotation) =>
            annotation.id === state.annotationId
              ? linkTarget(annotation, event.target)
              : annotation
          ),
          notice: null,
        },
        state.hovered
      ),
    EditedNote: reject,
    SavedDraft: reject,
    CancelledDraft: reject,
    PreviewedAnnotation: reject,
    ClosedPreview: reject,
    EditedAnnotation: reject,
    DeletedAnnotation: (state, event) => {
      if (!findAnnotation(state, event.id)) {
        return reject;
      }

      const annotations = withoutAnnotation(state, event.id);
      return state.annotationId === event.id
        ? picking({ annotations, notice: null }, state.hovered)
        : { ...state, annotations };
    },
    StartedLinking: reject,
    RequestedCollect: reject,
    SucceededCollect: reject,
    FailedCollect: reject,
  },
  collecting: {
    Toggled: reject,
    Cancelled: reject,
    PressedEscape: reject,
    Hovered: reject,
    Picked: reject,
    EditedNote: reject,
    SavedDraft: reject,
    CancelledDraft: reject,
    PreviewedAnnotation: reject,
    ClosedPreview: reject,
    EditedAnnotation: reject,
    DeletedAnnotation: reject,
    StartedLinking: reject,
    RequestedCollect: reject,
    SucceededCollect: () => idle,
    FailedCollect: (state, event) =>
      picking({ annotations: state.annotations, notice: event.reason }),
  },
};

export function transition(
  state: OverlayState,
  event: OverlayEvent
): Transition {
  const handler = table[state.status][event.type] as
    | ((
        state: OverlayState,
        event: OverlayEvent
      ) => OverlayState | typeof reject)
    | typeof reject;
  const next = handler === reject ? reject : handler(state, event);

  return next === reject
    ? {
        accepted: false,
        state,
        rejection: `${event.type} while ${state.status}`,
      }
    : { accepted: true, state: next };
}

/** Whether a state shows the picking session: outlines, pins and the panel. */
export function isSessionActive(
  state: OverlayState
): state is Exclude<OverlayState, { status: "idle" }> {
  return state.status !== "idle";
}

/** Whether page clicks pick elements in this state. */
export function acceptsPicks(
  state: OverlayState
): state is StateOf<"picking" | "drafting" | "linking"> {
  return (
    state.status === "picking" ||
    state.status === "drafting" ||
    state.status === "linking"
  );
}
