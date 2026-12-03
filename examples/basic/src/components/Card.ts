import type { Html } from "effect/ui/html";

// A view function, not a component: it renders as part of its caller's view.
// The caller chains children onto the returned section.
export const Card = <M>(ui: Html.H<M>, title: string) =>
  ui.section.class("card").children(ui.h2.class("card-title").children(title));
