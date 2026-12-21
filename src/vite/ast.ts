/**
 * A minimal view of the ESTree (with TypeScript extensions) that Vite's
 * parser returns, and the public AST operations. Offsets are UTF-16 indexes
 * into the parsed code.
 */

import { children } from "./ast-node.js";
import type { AstNode } from "./ast-types.js";

export type { AstNode } from "./ast-types.js";
export {
  child,
  children,
  isFunction,
  nameOf,
  parameterIdentifier,
  stringValue,
  unwrap,
} from "./ast-node.js";
export { walk } from "./ast-walk.js";

/** A function's parameters without a TypeScript `this` parameter. */
export function parametersOf(fn: AstNode): AstNode[] {
  return children(fn, "params").filter(
    (param) =>
      ![param.type === "Identifier", param.name === "this"].every(Boolean)
  );
}
