import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { App } from "./App.js";

Layer.launch(BrowserHost.mount(App, {}, document.getElementById("app")!)).pipe(
  Effect.runFork
);
