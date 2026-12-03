import "./styles.css";

import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { App } from "./App.ts";

// In `vite dev` the plugin's client has already installed the annotator
// before this module runs. This call only adds a callback. The `DEV` guard
// keeps the annotator out of production builds.
if (import.meta.env.DEV) {
  void import("@mikuexe/annotator-effect").then(({ Annotator }) => {
    Annotator.start({
      onCollect: (payload) => {
        Object.assign(window, { __lastAnnotations: payload });
        console.info("annotator-effect collected", payload);
      },
    });
  });
}

const container = document.getElementById("app");
if (container) {
  Layer.launch(BrowserHost.mount(App, {}, container)).pipe(Effect.runFork);
}
