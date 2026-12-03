import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

export const CollapsibleMessage = UiSchema.TaggedEnum({ ClickedToggle: {} });

export const Collapsible = Html.component({
  name: "Collapsible",
  model: Schema.Struct({ open: Schema.Boolean }),
  message: CollapsibleMessage,
  slots: ["summary", "body"],
}).make({
  init: () => ({ open: true }),
  update: ($) => ({ open: !$.model.open }),
  view: (h, model) =>
    h.section(
      h.header(
        h.slots.summary,
        h.button
          .on("click", CollapsibleMessage.ClickedToggle())
          .children(model.open ? "Hide" : "Show")
      ),
      model.open && h.slots.body
    ),
});
