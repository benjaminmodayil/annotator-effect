/**
 * A minimal view of the ESTree (with TypeScript extensions) that Vite's
 * parser returns, and a walker over it. Offsets are UTF-16 indexes into the
 * parsed code.
 */

export type AstNode = {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [key: string]: unknown;
};

function isNode(value: unknown): value is AstNode {
  if ([typeof value !== "object", value === null].some(Boolean)) {
    return false;
  }
  const node = value as { type?: unknown; start?: unknown };
  return [typeof node.type === "string", typeof node.start === "number"].every(
    Boolean
  );
}

export function child(node: AstNode, key: string): AstNode | null {
  const value = node[key];
  return isNode(value) ? value : null;
}

export function children(node: AstNode, key: string): AstNode[] {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
}

export function nameOf(node: AstNode | null): string | null {
  return node?.type === "Identifier" && typeof node.name === "string"
    ? node.name
    : null;
}

/** The value of a string literal, or a template literal without expressions. */
export function stringValue(node: AstNode | null): string | null {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }

  if (
    node?.type === "TemplateLiteral" &&
    children(node, "expressions").length === 0
  ) {
    const quasi = children(node, "quasis")[0];
    const cooked = (quasi?.value as { cooked?: unknown } | undefined)?.cooked;
    return typeof cooked === "string" ? cooked : null;
  }

  return null;
}

/** Transparent wrappers: a node under one of these holds the node it wraps in `expression`. */
const WRAPPER_TYPES = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

/** Strips parentheses and TypeScript-only wrappers such as `as` and `satisfies`. */
export function unwrap(node: AstNode | null): AstNode | null {
  let current = node;
  while (current && WRAPPER_TYPES.has(current.type)) {
    current = child(current, "expression");
  }
  return current;
}

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

declare const functionBrand: unique symbol;

/** A function declaration, function expression or arrow function. */
export type FunctionNode = AstNode & { readonly [functionBrand]: true };

export function isFunction(node: AstNode | null): node is FunctionNode {
  return node !== null && FUNCTION_TYPES.has(node.type);
}

/** A function's parameters without a TypeScript `this` parameter. */
export function parametersOf(fn: AstNode): AstNode[] {
  return children(fn, "params").filter(
    (param) =>
      ![param.type === "Identifier", param.name === "this"].every(Boolean)
  );
}

/** The plain identifier a parameter binds, through a default value or a TS parameter property. */
export function parameterIdentifier(param: AstNode): AstNode | null {
  if (param.type === "Identifier") {
    return param;
  }
  if (param.type === "AssignmentPattern") {
    const left = child(param, "left");
    return left?.type === "Identifier" ? left : null;
  }
  if (param.type === "TSParameterProperty") {
    const inner = child(param, "parameter");
    return inner ? parameterIdentifier(inner) : null;
  }
  return null;
}

const SKIPPED_KEYS = new Set(["type", "start", "end", "range", "loc"]);

export type Visitor = {
  /** Return `false` to skip the node's children. */
  readonly enter?: (node: AstNode, parent: AstNode | null) => unknown;
  readonly leave?: (node: AstNode, parent: AstNode | null) => void;
};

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
