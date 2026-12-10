import type { AstNode } from "./ast.js";
import {
  child,
  children,
  isFunction,
  nameOf,
  parameterIdentifier,
  parametersOf,
  stringValue,
  unwrap,
} from "./ast.js";
import { analyzeScopes, walkWithScope } from "./scope.js";
import type { Binding, Scope, ScopeIndex } from "./scope.js";
import { ELEMENT_TAGS, HELPER_TYPE_NAMES, isEffectUiSource } from "./tags.js";

/**
 * A place in a module where an element builder starts. `position` is the
 * offset reported as the element's call site.
 *
 * - `chain`: `h.div.class(…)`. Insert `.attr(…)` at `at`.
 * - `call`: `h.div(…)`. Insert `.attr(…).children` at `at`, since `.attr`
 *   turns the callable shorthand into a plain builder.
 * - `el`: `h.el("x-tag", …)`. Insert `.attr(…)` after the call.
 * - `value`: a bare `h.div` handed on, such as `parts.root(h.div)`. Wrap it
 *   so a caller that calls it still can.
 * - `external`: a call that receives `h` and that this module can't see
 *   into, such as a kit component or an imported helper. Wrap its result;
 *   the runtime annotates it only if it is a builder with no source yet.
 */
export type ElementSite =
  | {
      readonly kind: "chain" | "call" | "el";
      readonly at: number;
      readonly position: number;
    }
  | {
      readonly kind: "value" | "external";
      readonly start: number;
      readonly end: number;
      readonly position: number;
    };

export type ComponentDefinition = {
  readonly name: string;
  readonly position: number;
};

/** An `h` member use that is left alone, with why. */
export type SkippedSite = {
  readonly reason: "computed-member" | "optional-call" | "assignment-target";
  readonly position: number;
};

export type ModuleAnalysis = {
  readonly sites: readonly ElementSite[];
  readonly definitions: readonly ComponentDefinition[];
  readonly skipped: readonly SkippedSite[];
};

type CallRecord = { readonly node: AstNode; readonly scope: Scope };

export function analyzeModule(program: AstNode): ModuleAnalysis {
  const index = analyzeScopes(program);
  const helpers = new Set<Binding>();
  const definitionCalls = new Map<AstNode, ComponentDefinition>();
  const calls: CallRecord[] = [];

  walkWithScope(program, index, (node, _parent, scope) => {
    if (node.type === "CallExpression") {
      const definition = componentDefinitionOf(node, scope);
      if (definition) {
        definitionCalls.set(node, definition);
      }
      calls.push({ node, scope });
    }
    if (isFunction(node)) {
      markTypedParameters(node, index, helpers);
    }
  });

  const context: Context = { index, helpers, definitionCalls };
  for (const call of calls) {
    seedFromDefinitionMethods(call, context);
  }
  propagate(calls, context);

  return {
    ...collectSites(program, context),
    definitions: [...definitionCalls.values()],
  };
}

type Context = {
  readonly index: ScopeIndex;
  readonly helpers: Set<Binding>;
  readonly definitionCalls: ReadonlyMap<AstNode, ComponentDefinition>;
};

// `Html.component({ name: "…" })`, `Component.define({ name: "…" })`, or
// either imported by name, from an effect/ui module.
function constructorNameOf(
  callee: AstNode | null,
  scope: Scope
): string | null {
  if (callee?.type === "MemberExpression" && !callee.computed) {
    return importedFromEffectUi(child(callee, "object"), scope)
      ? nameOf(child(callee, "property"))
      : null;
  }
  return callee?.type === "Identifier"
    ? effectUiImportName(callee, scope)
    : null;
}

function definitionName(options: AstNode): string | null {
  for (const property of children(options, "properties")) {
    if (property.type === "Property" && propertyKey(property) === "name") {
      return stringValue(unwrap(child(property, "value")));
    }
  }
  return null;
}

function componentDefinitionOf(
  call: AstNode,
  scope: Scope
): ComponentDefinition | null {
  const callee = unwrap(child(call, "callee"));
  const constructorName = constructorNameOf(callee, scope);
  if (constructorName !== "component" && constructorName !== "define") {
    return null;
  }

  const options = unwrap(children(call, "arguments")[0] ?? null);
  if (options?.type !== "ObjectExpression") {
    return null;
  }

  const name = definitionName(options);
  const callStart = callee?.start ?? call.start;
  return name ? { name, position: callStart } : null;
}

function importedFromEffectUi(node: AstNode | null, scope: Scope): boolean {
  const name = nameOf(node);
  const binding = name ? scope.lookup(name) : undefined;
  return binding?.kind === "import" && isEffectUiSource(binding.importSource);
}

function effectUiImportName(node: AstNode, scope: Scope): string | null {
  const name = nameOf(node);
  const binding = name ? scope.lookup(name) : undefined;
  return binding?.kind === "import" && isEffectUiSource(binding.importSource)
    ? (binding.importedName ?? null)
    : null;
}

function propertyKey(property: AstNode): string | null {
  if (property.computed === true) {
    return null;
  }
  const key = child(property, "key");
  return nameOf(key) ?? stringValue(key);
}

// A parameter typed `Html.H<M>`, `View.Helper<…>` and the like is an `h`.
function markTypedParameters(
  fn: AstNode,
  index: ScopeIndex,
  helpers: Set<Binding>
) {
  const scope = index.scopeOf.get(fn);
  if (!scope) {
    return;
  }

  for (const param of parametersOf(fn)) {
    const identifier = parameterIdentifier(param);
    const name = nameOf(identifier);
    const annotation = child(
      child(identifier ?? param, "typeAnnotation") ?? param,
      "typeAnnotation"
    );
    if (name && annotation && isHelperType(annotation, scope)) {
      const binding = scope.bindings.get(name);
      if (binding) {
        helpers.add(binding);
      }
    }
  }
}

function isHelperType(type: AstNode, scope: Scope): boolean {
  if (type.type !== "TSTypeReference") {
    return false;
  }

  const typeName = child(type, "typeName");
  if (typeName?.type === "TSQualifiedName") {
    const right = nameOf(child(typeName, "right"));
    return (
      right !== null &&
      HELPER_TYPE_NAMES.has(right) &&
      importedFromEffectUi(child(typeName, "left"), scope)
    );
  }

  if (typeName?.type === "Identifier") {
    const imported = effectUiImportName(typeName, scope);
    return imported !== null && HELPER_TYPE_NAMES.has(imported);
  }

  return false;
}

/** Whether an expression is a component definition: the call itself or a binding of it. */
function isDefinition(
  node: AstNode | null,
  scope: Scope,
  context: Context
): boolean {
  const expression = unwrap(node);
  if (!expression) {
    return false;
  }
  if (context.definitionCalls.has(expression)) {
    return true;
  }

  const name = nameOf(expression);
  const declarator = name ? scope.lookup(name)?.declarator : undefined;
  const init = declarator ? unwrap(child(declarator, "init")) : null;
  return init !== null && context.definitionCalls.has(init);
}

// `Def.make({ view })`, `Def.view(fn)` and `Def.fragment(fn)` hand `h` to
// their function first.
function markOptionsView(options: AstNode, scope: Scope, context: Context) {
  for (const property of children(options, "properties")) {
    if (property.type === "Property" && propertyKey(property) === "view") {
      markParameter(
        resolveFunction(child(property, "value"), scope, context),
        0,
        context
      );
    }
  }
}

// The callee of `Def.<method>(...)`, when `Def` is a component definition.
function definitionMethodOf(
  callee: AstNode | null,
  scope: Scope,
  context: Context
): AstNode | null {
  if (callee?.type !== "MemberExpression" || callee.computed === true) {
    return null;
  }
  return isDefinition(child(callee, "object"), scope, context) ? callee : null;
}

function seedFromDefinitionMethods(call: CallRecord, context: Context) {
  const callee = definitionMethodOf(
    unwrap(child(call.node, "callee")),
    call.scope,
    context
  );
  if (!callee) {
    return;
  }

  const method = nameOf(child(callee, "property"));
  const first = children(call.node, "arguments")[0] ?? null;
  if (method === "view" || method === "fragment") {
    markParameter(resolveFunction(first, call.scope, context), 0, context);
    return;
  }

  const options = unwrap(first);
  if (method === "make" && options?.type === "ObjectExpression") {
    markOptionsView(options, call.scope, context);
  }
}

/**
 * The function an expression names in this module: an inline function, a
 * function declaration, a variable bound to one, or a variable bound to
 * `Def.view(fn)` or `Def.fragment(fn)`.
 */
function resolveFunction(
  node: AstNode | null,
  scope: Scope,
  context: Context
): AstNode | null {
  const expression = unwrap(node);
  if (isFunction(expression)) {
    return expression;
  }

  const binding = lookupBinding(expression, scope);
  if (binding?.fn) {
    return binding.fn;
  }

  return resolveBoundFunction(binding, scope, context);
}

function lookupBinding(expression: AstNode | null, scope: Scope) {
  const name = nameOf(expression);
  return name ? scope.lookup(name) : undefined;
}

// A variable bound to a function, or to `Def.view(fn)` / `Def.fragment(fn)`.
function resolveBoundFunction(
  binding: ReturnType<typeof lookupBinding>,
  scope: Scope,
  context: Context
): AstNode | null {
  const init = binding?.declarator
    ? unwrap(child(binding.declarator, "init"))
    : null;
  if (isFunction(init)) {
    return init;
  }

  return init?.type === "CallExpression"
    ? wrappedDefinitionFunction(init, scope, context)
    : null;
}

// `Def.view(fn)` or `Def.fragment(fn)`: the wrapped function, when the callee
// is a component definition.
function wrappedDefinitionFunction(
  call: AstNode,
  scope: Scope,
  context: Context
): AstNode | null {
  const callee = unwrap(child(call, "callee"));
  if (callee?.type !== "MemberExpression" || callee.computed === true) {
    return null;
  }
  const method = nameOf(child(callee, "property"));
  if (method !== "view" && method !== "fragment") {
    return null;
  }
  if (!isDefinition(child(callee, "object"), scope, context)) {
    return null;
  }
  const wrapped = unwrap(children(call, "arguments")[0] ?? null);
  return isFunction(wrapped) ? wrapped : null;
}

function markParameter(
  fn: AstNode | null,
  position: number,
  context: Context
): boolean {
  if (!fn) {
    return false;
  }
  const scope = context.index.scopeOf.get(fn);
  const param = parametersOf(fn)[position];
  const name = param ? nameOf(parameterIdentifier(param)) : null;
  const binding = name ? scope?.bindings.get(name) : undefined;
  if (!binding || context.helpers.has(binding)) {
    return false;
  }
  context.helpers.add(binding);
  return true;
}

function isHelper(
  node: AstNode | null,
  scope: Scope,
  context: Context
): boolean {
  const name = nameOf(node);
  const binding = name ? scope.lookup(name) : undefined;
  return binding !== undefined && context.helpers.has(binding);
}

// Follows `h` into this module's functions until nothing changes: a local
// function called with `h` takes it at that position, and `h.lazy(fn)`
// passes it to `fn` first.
function propagate(calls: readonly CallRecord[], context: Context) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const { node, scope } of calls) {
      changed = markFromCall(node, scope, context) || changed;
    }
  }
}

function isHelperLazyCall(
  callee: AstNode | null,
  scope: Scope,
  context: Context
): boolean {
  return (
    callee?.type === "MemberExpression" &&
    callee.computed !== true &&
    nameOf(child(callee, "property")) === "lazy" &&
    isHelper(child(callee, "object"), scope, context)
  );
}

// Returns whether this call marked a new helper parameter.
function markFromCall(node: AstNode, scope: Scope, context: Context): boolean {
  const callee = unwrap(child(node, "callee"));
  const args = children(node, "arguments");

  if (isHelperLazyCall(callee, scope, context)) {
    return markParameter(
      resolveFunction(args[0] ?? null, scope, context),
      0,
      context
    );
  }

  const fn =
    callee?.type === "Identifier"
      ? resolveFunction(callee, scope, context)
      : null;
  if (!fn) {
    return false;
  }
  let changed = false;
  args.forEach((arg, argIndex) => {
    if (isHelper(arg, scope, context)) {
      changed = markParameter(fn, argIndex, context) || changed;
    }
  });
  return changed;
}

function collectSites(
  program: AstNode,
  context: Context
): { sites: ElementSite[]; skipped: SkippedSite[] } {
  const sites: ElementSite[] = [];
  const skipped: SkippedSite[] = [];

  walkWithScope(program, context.index, (node, parent, scope) => {
    if (
      node.type === "MemberExpression" &&
      isHelper(child(node, "object"), scope, context)
    ) {
      collectMemberSite(node, parent, sites, skipped);
      return;
    }

    if (
      node.type === "CallExpression" &&
      isExternalCall(node, scope, context)
    ) {
      sites.push({
        kind: "external",
        start: node.start,
        end: node.end,
        position: node.start,
      });
    }
  });

  return { sites, skipped };
}

function collectNamedSite(
  name: string | null,
  member: AstNode,
  parent: AstNode | null,
  isCallee: boolean,
  sites: ElementSite[],
  skipped: SkippedSite[]
) {
  if (name === "el") {
    if (isCallee && parent !== null && parent.optional !== true) {
      sites.push({ kind: "el", at: parent.end, position: parent.start });
    }
    return;
  }
  if (!name || !ELEMENT_TAGS.has(name)) {
    return;
  }
  if (isCallee && parent !== null) {
    collectCallSite(member, parent, sites, skipped);
    return;
  }
  collectValueSite(member, parent, sites, skipped);
}

function collectCallSite(
  member: AstNode,
  parent: AstNode,
  sites: ElementSite[],
  skipped: SkippedSite[]
) {
  if (parent.optional === true) {
    skipped.push({ reason: "optional-call", position: member.start });
    return;
  }
  sites.push({ kind: "call", at: member.end, position: member.start });
}

function collectValueSite(
  member: AstNode,
  parent: AstNode | null,
  sites: ElementSite[],
  skipped: SkippedSite[]
) {
  if (
    parent?.type === "MemberExpression" &&
    child(parent, "object") === member
  ) {
    sites.push({ kind: "chain", at: member.end, position: member.start });
    return;
  }

  if (isAssignmentTarget(member, parent)) {
    skipped.push({ reason: "assignment-target", position: member.start });
    return;
  }

  sites.push({
    kind: "value",
    start: member.start,
    end: member.end,
    position: member.start,
  });
}

function collectMemberSite(
  member: AstNode,
  parent: AstNode | null,
  sites: ElementSite[],
  skipped: SkippedSite[]
) {
  if (member.computed === true) {
    skipped.push({ reason: "computed-member", position: member.start });
    return;
  }

  const name = nameOf(child(member, "property"));
  const isCallee =
    parent?.type === "CallExpression" && child(parent, "callee") === member;
  collectNamedSite(name, member, parent, isCallee, sites, skipped);
}

function isAssignmentTarget(member: AstNode, parent: AstNode | null): boolean {
  return (
    (parent?.type === "AssignmentExpression" &&
      child(parent, "left") === member) ||
    parent?.type === "UpdateExpression" ||
    (parent?.type === "UnaryExpression" && parent.operator === "delete")
  );
}

// A call that receives `h` and whose body this module can't follow.
function isExternalCall(
  call: AstNode,
  scope: Scope,
  context: Context
): boolean {
  if (call.optional === true) {
    return false;
  }
  const args = children(call, "arguments");
  if (!args.some((arg) => isHelper(arg, scope, context))) {
    return false;
  }

  const callee = unwrap(child(call, "callee"));
  if (!callee || callee.type === "Super" || callee.type === "Import") {
    return false;
  }
  if (
    callee.type === "MemberExpression" &&
    isHelper(child(callee, "object"), scope, context)
  ) {
    return false;
  }
  return resolveFunction(callee, scope, context) === null;
}
