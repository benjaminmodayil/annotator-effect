import { isNode } from "./ast-node.js";
import type { AstNode, Visitor } from "./ast-types.js";

export type { AstNode, Visitor } from "./ast-types.js";
export type { FunctionNode } from "./ast-node.js";
export {
  child,
  children,
  isFunction,
  nameOf,
  parameterIdentifier,
  parametersOf,
  stringValue,
  unwrap,
} from "./ast-node.js";

const SKIPPED_KEYS = new Set(["type", "start", "end", "range", "loc"]);

export function walk(root: AstNode, visitor: Visitor): void {
  const visit = (node: AstNode, parent: AstNode | null) => {
    if (visitor.enter?.(node, parent) === false) {
      return;
    }
    for (const key of Object.keys(node)) {
      if (!SKIPPED_KEYS.has(key)) {
        visitValue(node[key], node, visit);
      }
    }
    visitor.leave?.(node, parent);
  };

  visit(root, null);
}

function visitValue(
  value: unknown,
  parent: AstNode,
  visit: (node: AstNode, parent: AstNode | null) => void
) {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isNode(item)) {
        visit(item, parent);
      }
    }
    return;
  }
  if (isNode(value)) {
    visit(value, parent);
  }
}
