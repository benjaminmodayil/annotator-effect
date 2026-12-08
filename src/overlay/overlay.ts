/**
 * The overlay's public surface. The implementation sits beside it:
 * `session` holds the state and the host, `target` resolves what is being
 * annotated, `loop` runs the state/view/clipboard loop, `picking` and
 * `listeners` wire the page's input, and `controller` is what a caller
 * keeps.
 */
export { mountOverlay } from "./mount.js";
export type { OverlayController, OverlaySettings } from "./session.js";
