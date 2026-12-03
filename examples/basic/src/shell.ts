// A dev-only page that frames the app and annotates it from outside, as a
// review tool would. It is not a build entry.
import { Annotator } from "@mikuexe/annotator-effect";

const frame = document.createElement("iframe");
frame.title = "App under review";
document.body.append(frame);

Annotator.start({
  target: frame,
  onCollect: (payload) => {
    Object.assign(window, { __lastAnnotations: payload });
  },
});

frame.src = "/";
