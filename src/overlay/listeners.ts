import { FRAME_TARGET_ATTRIBUTE } from "../constants.js";
import { matchesHotkey } from "../hotkey.js";
import { isSessionActive } from "./machine.js";
import type {
  OverlayContext,
  OverlayListeners,
  OverlayLoop,
  Picking,
} from "./session.js";
import { raise, suppressFrameOverlay } from "./target.js";

export function createListeners(
  context: OverlayContext,
  loop: OverlayLoop,
  picking: Picking
): OverlayListeners {
  let frameForLoad: HTMLIFrameElement | null = null;
  const onKeyDown = createKeyHandler(context, loop);
  const onToggle = createToggleHandler(context, loop);

  const onFrameLoad = () => {
    detach();
    picking.stop();
    context.refreshTarget();
    attach();
    picking.sync(loop.state());
    loop.render();
  };

  // A framed page that runs the annotator would show its own overlay too.
  // The frame is marked before it loads, and asked again once it has.
  const claimFrame = () => {
    const frame = context.target().frame;
    if (!frame) {
      return;
    }
    frame.setAttribute(FRAME_TARGET_ATTRIBUTE, "");
    suppressFrameOverlay(frame);
    if (frameForLoad !== frame) {
      frameForLoad?.removeEventListener("load", onFrameLoad);
      frame.addEventListener("load", onFrameLoad);
      frameForLoad = frame;
    }
  };

  const attach = () => {
    keyTargets(context).forEach((doc) =>
      doc.addEventListener("keydown", onKeyDown)
    );
    context.hostDocument.addEventListener("toggle", onToggle, true);
    claimFrame();
  };

  const detach = () => {
    keyTargets(context).forEach((doc) =>
      doc.removeEventListener("keydown", onKeyDown)
    );
    context.hostDocument.removeEventListener("toggle", onToggle, true);
    frameForLoad?.removeEventListener("load", onFrameLoad);
    frameForLoad = null;
  };

  return { attach, detach };
}

function createKeyHandler(context: OverlayContext, loop: OverlayLoop) {
  return (event: Event) => {
    const keyboard = event as KeyboardEvent;
    if (matchesHotkey(keyboard, context.settings().hotkey)) {
      keyboard.preventDefault();
      loop.dispatch({ type: "Toggled" });
      return;
    }

    if (
      [keyboard.key === "Escape", isSessionActive(loop.state())].every(Boolean)
    ) {
      keyboard.preventDefault();
      loop.dispatch({ type: "PressedEscape" });
    }
  };
}

function createToggleHandler(context: OverlayContext, loop: OverlayLoop) {
  // A dialog or popover the page opens lands in the top layer above the
  // overlay; raising again keeps outlines visible over it.
  return (event: Event) => {
    if (
      [
        isSessionActive(loop.state()),
        event.target !== context.host,
        (event as ToggleEvent).newState === "open",
      ].every(Boolean)
    ) {
      raise(context.host);
    }
  };
}

function keyTargets(context: OverlayContext): Document[] {
  const documents = [context.hostDocument, context.target().document];
  return [...new Set(documents.filter((doc): doc is Document => doc !== null))];
}
