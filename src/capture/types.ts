import type { SourceLocation } from "../types.js";

/** The effect/ui instance that owns a node (resolution layer A). */
export type ComponentOwner = {
  /** The instance number its `MessageLog` entries carry. */
  instance: number;
  path: string;
  component: string;
  /** The path of the mounted root the instance belongs to. */
  rootPath: string;
};

/**
 * What capture asks of the runtime. Both lookups may be missing: capture
 * then keeps what the DOM alone can tell.
 */
export type SourceResolver = {
  /** Layer A: the owning instance of a node, if a registered root owns it. */
  ownerOf: (node: Node) => ComponentOwner | undefined;
  /** Layer C: definition sites recorded for a component name. */
  definitionsOf: (componentName: string) => SourceLocation[];
};
