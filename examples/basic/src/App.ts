import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Field, Input, Switch } from "effect/ui/kit";
import { Card } from "./components/Card.ts";
import { Collapsible } from "./components/Collapsible.ts";
import { NoteList } from "./components/NoteList.ts";

const AppMessage = UiSchema.TaggedEnum({
  UpdatedDraftInput: { title: Schema.String },
  ToggledCompactSwitch: { checked: Schema.Boolean },
});

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ draft: Schema.String, compact: Schema.Boolean }),
  message: AppMessage,
}).make({
  init: () => ({ draft: "", compact: false }),
  update: {
    UpdatedDraftInput: ($, { title }) => $.evolve({ draft: title }),
    ToggledCompactSwitch: ($, { checked }) => $.evolve({ compact: checked }),
  },
  view: (h, model) =>
    h.main.class("shell").children(
      h.header
        .class("masthead")
        .children(
          h.h1("Field notes"),
          h.p
            .class("lede")
            .children(
              "Press Alt+A, pick an element, write a note, then Collect."
            )
        ),
      Card(h, "Notes").children(
        NoteList(h, { key: "notes", props: { compact: model.compact } })
      ),
      Card(h, "Settings").children(
        Switch(h, {
          props: { checked: model.compact },
          onToggle: ({ checked }) =>
            AppMessage.ToggledCompactSwitch({ checked }),
          view: (parts) =>
            h.label
              .class("setting")
              .children(
                parts
                  .root(h.button.class("switch"))
                  .children(parts.thumb(h.span.class("switch-thumb"))),
                "Compact list"
              ),
        }),
        Field(h, {
          key: "draft",
          props: { invalid: false },
          view: (field) =>
            field.root(h.div.class("field")).children(
              field.label(h.label.class("field-label")).children("Draft title"),
              Input(h, {
                element: field.control(h.input.class("field-input")),
                props: { value: model.draft },
                onUpdate: ({ value }) =>
                  AppMessage.UpdatedDraftInput({ title: value }),
              })
            ),
        })
      ),
      Collapsible(h, {
        key: "about",
        slots: {
          summary: h.h2.class("about-title").children("About this example"),
          body: [
            h.p
              .class("about-body")
              .children(
                "Each element carries its call site. The overlay adds the owning component and its definition."
              ),
          ],
        },
      })
    ),
});
