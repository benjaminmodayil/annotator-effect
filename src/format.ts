import type {
  Annotation,
  AnnotationCollection,
  AnnotationTarget,
  AnnotatorOutput,
  ComponentFrame,
  PageContext,
  SourceKind,
  SourceLocation,
} from "./types.js";

const TASK_FRAMING =
  "Please update the UI based on these source-linked annotations.";

const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  element: "element call site",
  "ancestor-element": "nearest ancestor element call site",
  "component-definition": "component definition",
};

export function createAnnotationCollection(
  annotations: Annotation[],
  page = getPageContext()
): AnnotationCollection {
  return {
    annotations,
    createdAt: new Date().toISOString(),
    page,
  };
}

export function getPageContext(targetDocument?: Document | null): PageContext {
  const activeDocument =
    targetDocument ?? (typeof document === "undefined" ? null : document);
  const location = activeDocument?.location;

  return {
    domain: location?.hostname ?? "",
    path: location?.pathname ?? "",
  };
}

export function formatAnnotationCollection(
  collection: AnnotationCollection,
  output: AnnotatorOutput = "markdown"
): string {
  if (output === "json") {
    return formatJson(collection);
  }

  const markdown = formatMarkdown(collection);

  if (output === "markdown") {
    return markdown;
  }

  return `${markdown}\n\n## JSON Payload\n\n\`\`\`json\n${formatJson(collection)}\n\`\`\``;
}

export function formatMarkdown(collection: AnnotationCollection): string {
  const lines = [
    TASK_FRAMING,
    "",
    `Collected at: ${collection.createdAt}`,
    `Domain: ${collection.page.domain}`,
    `Path: ${collection.page.path}`,
    "",
  ];

  if (collection.annotations.length === 0) {
    lines.push("No annotations were collected.");
    return lines.join("\n");
  }

  collection.annotations.forEach((annotation, index) => {
    lines.push(`## Annotation ${index + 1}`);
    lines.push("");
    lines.push(`ID: ${annotation.id}`);
    lines.push(`Note: ${annotation.note || "(no note provided)"}`);

    annotation.targets.forEach((target, targetIndex) => {
      const label =
        annotation.targets.length === 1 ? "" : `Target ${targetIndex + 1} `;
      appendTargetMarkdown(lines, target, label);
    });

    lines.push("");
  });

  return lines.join("\n").trimEnd();
}

/** `file:line:col`, or as much of it as is known; empty without a file. */
export function formatLocation(location: SourceLocation): string {
  if (!location.filePath) {
    return "";
  }

  const line = location.lineNumber ? `:${location.lineNumber}` : "";
  const column =
    location.lineNumber && location.columnNumber
      ? `:${location.columnNumber}`
      : "";

  return `${location.filePath}${line}${column}`;
}

function formatJson(collection: AnnotationCollection): string {
  return JSON.stringify(collection, null, 2);
}

function appendTargetMarkdown(
  lines: string[],
  target: AnnotationTarget,
  label: string
) {
  const source = target.source;
  const location = source ? formatLocation(source) : "";

  pushLabeledLine(
    lines,
    label,
    "Source",
    location && source ? `${location} (${SOURCE_KIND_LABELS[source.kind]})` : ""
  );
  pushLabeledLine(
    lines,
    label,
    "Nearest Effect UI component",
    target.componentPath[0] ?? source?.componentName
  );
  if (target.componentPath.length > 1) {
    pushLabeledLine(
      lines,
      label,
      "Effect UI owner path",
      target.componentPath.join(" › ")
    );
  }
  pushLabeledLine(lines, label, "Effect UI instance path", target.instancePath);
  pushComponentStack(lines, target.componentStack, label);
  lines.push(`${label}Element tag: ${target.element.tagName}`);
  pushLabeledLine(lines, label, "Element HTML", target.element.html);
  pushLabeledLine(lines, label, "Element text", target.element.text);
  pushLabeledLine(lines, label, "Selector", target.element.selector);
}

function pushLabeledLine(
  lines: string[],
  label: string,
  name: string,
  value: string | null | undefined
) {
  if (value) {
    lines.push(`${label}${name}: ${value}`);
  }
}

function pushComponentStack(
  lines: string[],
  stack: ComponentFrame[],
  label: string
) {
  if (!stack.length) {
    return;
  }

  lines.push(`${label}Component definitions:`);
  stack.forEach((frame) => lines.push(`- ${formatFrame(frame)}`));
}

export function formatFrame(frame: ComponentFrame): string {
  const sites = frame.definitions.map(formatLocation).filter(Boolean);

  if (sites.length === 0) {
    return `${frame.componentName} (definition not recorded: library or untransformed module)`;
  }

  if (sites.length === 1) {
    return `${frame.componentName}: ${sites[0] ?? ""}`;
  }

  return `${frame.componentName}: ambiguous, ${sites.length} components share this name: ${sites.join(", ")}`;
}
