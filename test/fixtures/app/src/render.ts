import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";
import { App } from "./App.js";

export const render = (): Promise<string> =>
  Effect.runPromise(
    HtmlServer.renderToHtml(App, {}).pipe(
      Effect.map((rendered) => rendered.html)
    )
  );
