import type { Html } from "effect/ui/html";
import type { Ui } from "./ui-types.js";

export const Panel = <M>(ui: Html.H<M>) => ui.aside.class("panel");

export const Badge = <M>(h: Ui<M>, text: string) =>
  h.span.class("badge").children(text);
