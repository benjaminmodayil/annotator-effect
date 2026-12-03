import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button, Switch } from "effect/ui/kit";
import { Collapsible } from "./Collapsible.js";
import { Badge, Panel } from "./helpers.js";

const AppMessage = UiSchema.TaggedEnum({
  ToggledNotify: { checked: Schema.Boolean },
});

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ notify: Schema.Boolean }),
  message: AppMessage,
}).make({
  init: () => ({ notify: false }),
  update: { ToggledNotify: ($, { checked }) => $.evolve({ notify: checked }) },
  view: (ui, model) =>
    ui.main.attr("id", "app-main").children(
      Panel(ui)
        .attr("id", "panel")
        .children(ui.h1.attr("id", "title").children("Fixture")),
      Badge(ui, "beta"),
      Collapsible(ui, {
        key: "details",
        slots: {
          summary: ui.h2.attr("id", "summary").children("Details"),
          body: [ui.p.attr("id", "body").children("Body")],
        },
      }),
      Switch(ui, {
        props: { checked: model.notify },
        onToggle: ({ checked }) => AppMessage.ToggledNotify({ checked }),
        view: (parts) =>
          parts
            .root(ui.button.attr("id", "switch"))
            .children(parts.thumb(ui.span.attr("id", "thumb"))),
      }),
      Button(ui, { props: { type: "button" } })
        .attr("id", "kit-button")
        .children("Kit")
    ),
});
