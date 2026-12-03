import type { Html } from "effect/ui/html";

// An app-level alias: the plugin only recognizes `h` types imported from
// effect/ui, so helpers typed with this alias are not followed.
export type Ui<M> = Html.H<M>;
