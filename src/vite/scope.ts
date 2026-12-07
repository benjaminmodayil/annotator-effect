import type { AstNode } from "./ast.js";
import {
  child,
  children,
  isFunction,
  nameOf,
  parameterIdentifier,
  parametersOf,
  stringValue,
  walk,
} from "./ast.js";

export type BindingKind =
  "param" | "var" | "let" | "const" | "function" | "class" | "import" | "catch";

export type Binding = {
  readonly name: string;
  readonly kind: BindingKind;
  /** The `VariableDeclarator` of a variable bound by a plain identifier. */
  readonly declarator?: AstNode;
  /** The declaration of a function binding. */
  readonly fn?: AstNode;
  /** The function and parameter index of a plain identifier parameter. */
  readonly param?: { readonly fn: AstNode; readonly index: number };
  readonly importSource?: string;
  /** `"default"`, `"*"` or the exported name. */
  readonly importedName?: string;
};

export class Scope {
  readonly bindings = new Map<string, Binding>();

  constructor(
    readonly parent: Scope | null,
    readonly isFunctionScope: boolean
  ) {}

  declare(binding: Binding): void {
    this.bindings.set(binding.name, binding);
  }

  functionScope(): Scope {
    return this.isFunctionScope || !this.parent
      ? this
      : this.parent.functionScope();
  }

  lookup(name: string): Binding | undefined {
    return this.bindings.get(name) ?? this.parent?.lookup(name);
  }
}

const BLOCK_SCOPE_TYPES = new Set([
  "BlockStatement",
  "StaticBlock",
  "SwitchStatement",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "CatchClause",
  "TSModuleBlock",
]);

/** The lexical scopes of a module, keyed by the node that opens each one. */
export type ScopeIndex = {
  readonly module: Scope;
  readonly scopeOf: ReadonlyMap<AstNode, Scope>;
};

/** Declares the names a statement-level node binds in the scope around it. */
function declareStatementNode(
  scope: Scope,
  module: Scope,
  node: AstNode
): void {
  if (node.type === "ImportDeclaration") {
    declareImports(module, node);
    return;
  }

  if (node.type === "FunctionDeclaration") {
    const name = nameOf(child(node, "id"));
    if (name) {
      scope.declare({ name, kind: "function", fn: node });
    }
    return;
  }

  if (node.type === "ClassDeclaration") {
    const name = nameOf(child(node, "id"));
    if (name) {
      scope.declare({ name, kind: "class" });
    }
    return;
  }

  if (node.type === "VariableDeclaration") {
    declareVariables(scope, node);
  }
}

/** Opens the scope a function node carries, including its own name and parameters. */
function openFunctionScope(
  node: AstNode,
  parent: Scope,
  scopeOf: Map<AstNode, Scope>
): Scope {
  const scope = new Scope(parent, true);
  scopeOf.set(node, scope);
  if (node.type === "FunctionExpression") {
    const name = nameOf(child(node, "id"));
    if (name) {
      scope.declare({ name, kind: "function", fn: node });
    }
  }
  declareParameters(scope, node);
  return scope;
}

/** Opens the scope a block-level node carries, and binds a catch parameter when it has one. */
function openBlockScope(
  node: AstNode,
  parent: Scope,
  scopeOf: Map<AstNode, Scope>
): Scope {
  const scope = new Scope(parent, false);
  scopeOf.set(node, scope);
  if (node.type === "CatchClause") {
    for (const name of patternNames(child(node, "param"))) {
      scope.declare({ name, kind: "catch" });
    }
  }
  return scope;
}

export function analyzeScopes(program: AstNode): ScopeIndex {
  const module = new Scope(null, true);
  const scopeOf = new Map<AstNode, Scope>([[program, module]]);
  const stack: Scope[] = [module];
  const current = () => stack[stack.length - 1] ?? module;

  walk(program, {
    enter: (node) => {
      if (node === program) {
        return true;
      }

      if (node.type === "ImportDeclaration") {
        declareStatementNode(module, module, node);
        return false;
      }

      declareStatementNode(current(), module, node);

      if (isFunction(node)) {
        stack.push(openFunctionScope(node, current(), scopeOf));
        return true;
      }

      if (BLOCK_SCOPE_TYPES.has(node.type)) {
        stack.push(openBlockScope(node, current(), scopeOf));
      }
      return true;
    },
    leave: (node) => {
      if (node !== program && scopeOf.has(node)) {
        stack.pop();
      }
    },
  });

  return { module, scopeOf };
}

/**
 * Walks a module with its scope chain: `scope()` is the innermost scope
 * around the node being visited.
 */
export function walkWithScope(
  program: AstNode,
  index: ScopeIndex,
  enter: (node: AstNode, parent: AstNode | null, scope: Scope) => void
): void {
  const stack: Scope[] = [];
  walk(program, {
    enter: (node, parent) => {
      const opened = index.scopeOf.get(node);
      if (opened) {
        stack.push(opened);
      }
      enter(node, parent, stack[stack.length - 1] ?? index.module);
    },
    leave: (node) => {
      if (index.scopeOf.has(node)) {
        stack.pop();
      }
    },
  });
}

function declareImports(module: Scope, node: AstNode) {
  const source = stringValue(child(node, "source"));
  if (source === null) {
    return;
  }

  for (const specifier of children(node, "specifiers")) {
    const name = nameOf(child(specifier, "local"));
    if (!name) {
      continue;
    }
    const importedName =
      specifier.type === "ImportNamespaceSpecifier"
        ? "*"
        : specifier.type === "ImportDefaultSpecifier"
          ? "default"
          : (nameOf(child(specifier, "imported")) ??
            stringValue(child(specifier, "imported")) ??
            name);
    module.declare({
      name,
      kind: "import",
      importSource: source,
      importedName,
    });
  }
}

function declareVariables(scope: Scope, node: AstNode) {
  const kind =
    node.kind === "var" ? "var" : node.kind === "const" ? "const" : "let";
  const target = kind === "var" ? scope.functionScope() : scope;

  for (const declarator of children(node, "declarations")) {
    const id = child(declarator, "id");
    if (id?.type === "Identifier") {
      const name = nameOf(id);
      if (name) {
        target.declare({ name, kind, declarator });
      }
      continue;
    }
    for (const name of patternNames(id)) {
      target.declare({ name, kind });
    }
  }
}

function declareParameters(scope: Scope, fn: AstNode) {
  parametersOf(fn).forEach((param, index) => {
    const identifier = parameterIdentifier(param);
    const name = nameOf(identifier);
    if (name) {
      scope.declare({ name, kind: "param", param: { fn, index } });
      return;
    }
    for (const patternName of patternNames(param)) {
      scope.declare({ name: patternName, kind: "param" });
    }
  });
}

function patternNames(pattern: AstNode | null): string[] {
  if (!pattern) {
    return [];
  }

  switch (pattern.type) {
    case "Identifier":
      return [nameOf(pattern) ?? ""].filter(Boolean);
    case "AssignmentPattern":
      return patternNames(child(pattern, "left"));
    case "RestElement":
      return patternNames(child(pattern, "argument"));
    case "TSParameterProperty":
      return patternNames(child(pattern, "parameter"));
    case "ArrayPattern":
      return children(pattern, "elements").flatMap(patternNames);
    case "ObjectPattern":
      return children(pattern, "properties").flatMap((property) =>
        property.type === "RestElement"
          ? patternNames(property)
          : patternNames(child(property, "value"))
      );
    default:
      return [];
  }
}
