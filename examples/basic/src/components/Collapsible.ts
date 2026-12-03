import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

export const CollapsibleMessage = UiSchema.TaggedEnum({ ClickedToggle: {} });

// A component with named slots: it owns the frame and the open state, and
// its parent fills `summary` and `body` with its own `h`.
export const Collapsible = Html.component({
  name: "Collapsible",
  model: Schema.Struct({ open: Schema.Boolean }),
  message: CollapsibleMessage,
  slots: ["summary", "body"],
}).make({
  init: () => ({ open: true }),
  update: ($) => ({ open: !$.model.open }),
  view: (h, model) =>
    h.section.class("collapsible").children(
      h.header.class("collapsible-header").children(
        h.slots.summary,
        h.button
          .class("ghost")
          .attrs({
            type: "button",
            "aria-expanded": model.open ? "true" : "false",
          })
          .on("click", CollapsibleMessage.ClickedToggle())
          .children(model.open ? "Hide" : "Show")
      ),
      model.open && h.div.class("collapsible-body").children(h.slots.body)
    ),
});
