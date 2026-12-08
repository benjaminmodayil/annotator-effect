import { createController } from "./controller.js";
import { createListeners } from "./listeners.js";
import { createLoop } from "./loop.js";
import { createPicking } from "./picking.js";
import { createContext, notReady } from "./session.js";
import type {
  OverlayController,
  OverlaySettings,
  PickingRef,
  ResolverLookup,
} from "./session.js";

export function mountOverlay(
  hostDocument: Document,
  initialSettings: OverlaySettings,
  resolverFor: ResolverLookup
): OverlayController {
  const context = createContext(hostDocument, initialSettings, resolverFor);
  // Dispatch and picking call each other, so picking lands after the loop.
  const pickingRef: PickingRef = {
    current: { stop: notReady, sync: notReady },
  };
  const loop = createLoop(context, pickingRef);
  const picking = createPicking(context, loop);
  pickingRef.current = picking;
  const listeners = createListeners(context, loop, picking);

  listeners.attach();
  loop.render();

  return createController(context, loop, picking, listeners);
}
