import type * as BrowserHost from "effect/ui/html/BrowserHost";
import type { SourceResolver } from "../capture.js";

/**
 * The annotator's state for one window: the effect/ui roots it has seen and
 * the lookups capture needs. A parent page reads a framed page's agent to
 * resolve nodes inside that frame, since only the frame's own copy of
 * effect/ui knows the frame's roots.
 */
export type Agent = SourceResolver & {
  readonly version: 1;
  /** Registers each root that mounts with it. Pass it to a mount as `BrowserHost.Controllables`. */
  readonly controllables: BrowserHost.Controllables;
  readonly roots: () => readonly BrowserHost.Controllable[];
  /** Installs the window hook that effect/ui reads at mount time. */
  readonly installHook: () => void;
  /** Asks this window not to show its own overlay, because a parent annotates it. */
  readonly suppressOverlay: () => void;
  readonly isOverlaySuppressed: () => boolean;
  readonly onSuppressOverlay: (listener: () => void) => () => void;
};

export type WindowSlots = Record<symbol, unknown>;
