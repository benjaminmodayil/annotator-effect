import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const Note = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  done: Schema.Boolean,
});

export const NoteListMessage = UiSchema.TaggedEnum({
  ClickedNote: { id: Schema.String },
});

const initialNotes = [
  { id: "n1", title: "Draft the release notes", done: false },
  { id: "n2", title: "Review the onboarding copy", done: true },
  { id: "n3", title: "Measure the slow search page", done: false },
];

export const NoteList = Html.component({
  name: "NoteList",
  props: Schema.Struct({ compact: Schema.Boolean }),
  model: Schema.Struct({ notes: Schema.Array(Note) }),
  message: NoteListMessage,
}).make({
  init: () => ({ notes: initialNotes }),
  update: {
    ClickedNote: ($, { id }) =>
      $.evolve({
        notes: (notes) =>
          notes.map((note) =>
            note.id === id ? { ...note, done: !note.done } : note
          ),
      }),
  },
  // The helper is called `html` here, not `h`.
  view: (html, model) =>
    html.ul.class(html.props.compact ? "notes compact" : "notes").children(
      model.notes.map((note) =>
        html.li.key(note.id).children(
          html.button
            .class(note.done ? "note done" : "note")
            .attrs({
              type: "button",
              "aria-pressed": note.done ? "true" : "false",
            })
            .on("click", NoteListMessage.ClickedNote({ id: note.id }))
            .children(note.title)
        )
      )
    ),
});
