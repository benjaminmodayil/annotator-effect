import {
  GREATEST_LOWER_BOUND,
  originalPositionFor,
  TraceMap,
} from "@jridgewell/trace-mapping";
import type { SourceMapInput } from "@jridgewell/trace-mapping";
import MagicString from "magic-string";
import type { SourceMap } from "magic-string";

import { SOURCE_ATTRIBUTE, VIRTUAL_RUNTIME_ID } from "../constants.js";
import { analyzeModule } from "./analyze.js";
import type { ElementSite, ModuleAnalysis } from "./analyze.js";
import type { AstNode } from "./ast.js";

const TAG_HELPER = "__annotatorEffectTag";
const CALL_HELPER = "__annotatorEffectCall";
const REGISTER_HELPER = "__annotatorEffectRegister";

export type TransformModuleOptions = {
  /** The module id, used as the source map's source. */
  readonly id: string;
  /** The path reported in locations, such as `src/App.ts`. */
  readonly filePath: string;
  readonly parse: (code: string) => AstNode;
  /**
   * The map from `code` back to the original file, when earlier transforms
   * changed it. Locations are traced through it; without it they are read
   * from `code` directly.
   */
  readonly inputMap?: SourceMapInput | null;
};

export type TransformModuleResult = {
  readonly code: string;
  readonly map: SourceMap;
  readonly analysis: ModuleAnalysis;
};

type HelperUse = { readonly tag: boolean; readonly call: boolean };

/** Writes the annotation for one site into `output` and reports the helpers it needs. */
function annotateSite(
  output: MagicString,
  site: ElementSite,
  location: string
): HelperUse {
  const attribute = JSON.stringify(SOURCE_ATTRIBUTE);
  switch (site.kind) {
    case "chain":
    case "el":
      output.appendLeft(site.at, `.attr(${attribute}, ${location})`);
      return { tag: false, call: false };
    case "call":
      output.appendLeft(site.at, `.attr(${attribute}, ${location}).children`);
      return { tag: false, call: false };
    case "value":
      output.appendRight(site.start, `${TAG_HELPER}(`);
      output.prependLeft(site.end, `, ${location})`);
      return { tag: true, call: false };
    case "external":
    default:
      output.appendRight(site.start, `${CALL_HELPER}(`);
      output.prependLeft(site.end, `, ${location})`);
      return { tag: false, call: true };
  }
}

/**
 * Adds source attributes to the element builders of one module and
 * registers its component definitions. Returns `null` when the module has
 * nothing to change.
 */
export function transformModule(
  code: string,
  options: TransformModuleOptions
): TransformModuleResult | null {
  const analysis = analyzeModule(options.parse(code));
  if (analysis.sites.length === 0 && analysis.definitions.length === 0) {
    return null;
  }

  const locate = createLocator(code, options.inputMap ?? null);
  const output = new MagicString(code);
  const used = { tag: false, call: false };

  for (const site of analysis.sites) {
    const position = locate(site.position);
    if (!position) {
      continue;
    }
    const location = JSON.stringify(
      `${options.filePath}:${position.line}:${position.column}`
    );
    const needs = annotateSite(output, site, location);
    used.tag = [used.tag, needs.tag].some(Boolean);
    used.call = [used.call, needs.call].some(Boolean);
  }

  const definitions = analysis.definitions.flatMap((definition) => {
    const position = locate(definition.position);
    return position
      ? [[definition.name, position.line, position.column] as const]
      : [];
  });

  const imports = [
    used.tag && `tag as ${TAG_HELPER}`,
    used.call && `call as ${CALL_HELPER}`,
    definitions.length > 0 && `register as ${REGISTER_HELPER}`,
  ].filter((entry): entry is string => typeof entry === "string");

  if (imports.length > 0) {
    output.append(
      `\nimport { ${imports.join(", ")} } from ${JSON.stringify(VIRTUAL_RUNTIME_ID)};\n`
    );
  }
  if (definitions.length > 0) {
    output.append(
      `${REGISTER_HELPER}(${JSON.stringify(options.filePath)}, ${JSON.stringify(definitions)});\n`
    );
  }

  return {
    code: output.toString(),
    map: output.generateMap({
      hires: "boundary",
      source: options.id,
      includeContent: true,
    }),
    analysis,
  };
}

type Position = { readonly line: number; readonly column: number };

/** Maps an offset in `code` to a 1-based line and column in the original file. */
export function createLocator(
  code: string,
  inputMap: SourceMapInput | null
): (offset: number) => Position | null {
  const lineStarts = [0];
  for (let index = 0; index < code.length; index++) {
    if (code.charCodeAt(index) === 10) {
      lineStarts.push(index + 1);
    }
  }
  const traced = inputMap ? new TraceMap(inputMap) : null;

  return (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((lineStarts[middle] ?? 0) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    const line = low + 1;
    const column = offset - (lineStarts[low] ?? 0);

    if (!traced) {
      return { line, column: column + 1 };
    }

    const original = originalPositionFor(traced, {
      line,
      column,
      bias: GREATEST_LOWER_BOUND,
    });
    if ([original.line === null, original.column === null].some(Boolean)) {
      return null;
    }
    return { line: Number(original.line), column: Number(original.column) + 1 };
  };
}
