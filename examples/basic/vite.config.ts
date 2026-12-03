import { DevToolsVite } from "@effect/ui-devtools/node";
import { annotatorEffect } from "@mikuexe/annotator-effect/vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Both plugins apply to `vite dev` only. The DevTools one is here to show
  // that the annotator and the DevTools overlay share effect/ui's hook.
  plugins: [
    annotatorEffect({ position: "bottom-left" }),
    DevToolsVite.plugin(),
  ],
});
