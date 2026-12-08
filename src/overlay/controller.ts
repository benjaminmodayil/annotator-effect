import type {
  OverlayContext,
  OverlayController,
  OverlayListeners,
  OverlayLoop,
  Picking,
} from "./session.js";

export function createController(
  context: OverlayContext,
  loop: OverlayLoop,
  picking: Picking,
  listeners: OverlayListeners
): OverlayController {
  return {
    host: context.host,
    state: loop.state,
    dispatch: loop.dispatch,
    update: (next) => {
      const targetChanged = next.target !== context.settings().target;
      // Detach before the target moves: the listeners sit on its document.
      listeners.detach();
      if (targetChanged) {
        picking.stop();
      }
      context.useSettings(next);
      listeners.attach();
      picking.sync(loop.state());
      loop.render();
    },
    destroy: () => {
      if (!loop.stop()) {
        return;
      }
      listeners.detach();
      picking.stop();
      context.view.dispose();
      context.host.remove();
    },
  };
}
