/**
 * Reads component names out of an effect/ui instance path.
 *
 * A path is the root segment, `/Name` or `/Name[key]`, then one segment per
 * child: `/Name[key]` for a component and `/[slot]` for a placed slot. A
 * segment's name ends at its first `[` and its key at the first `]/` or at
 * the end of the path. Names escape `%` and `[`; keys escape `%` and the `/`
 * of `]/` (effect/ui/internal/paths.ts). A root's name may itself hold `/`,
 * so the root's path is passed in rather than guessed.
 */

/** Component names from the root to the owning instance. */
export function componentNamesFromPath(
  path: string,
  rootPath: string
): string[] {
  if (!rootPath.startsWith("/") || !path.startsWith(rootPath)) {
    return [];
  }

  const names = [rootNameOf(rootPath)];
  const rest = path.slice(rootPath.length);
  let index = 0;

  while (index < rest.length) {
    if (rest[index] !== "/") {
      return [];
    }

    const segment = readSegment(rest, index + 1);
    if (!segment) {
      return [];
    }

    if (segment.name !== null) {
      names.push(segment.name);
    }
    index = segment.end;
  }

  return names;
}

function rootNameOf(rootPath: string): string {
  const body = rootPath.slice(1);
  const bracket = body.indexOf("[");
  return unescapeName(bracket === -1 ? body : body.slice(0, bracket));
}

type Segment = { name: string | null; end: number };

function readSegment(rest: string, start: number): Segment | null {
  if (rest[start] === "[") {
    const end = keyEnd(rest, start + 1);
    return end === -1 ? null : { name: null, end };
  }

  const bracket = rest.indexOf("[", start);
  if (bracket === -1) {
    return null;
  }

  const end = keyEnd(rest, bracket + 1);
  return end === -1
    ? null
    : { name: unescapeName(rest.slice(start, bracket)), end };
}

// Returns the index just past a key's closing `]`.
function keyEnd(rest: string, start: number): number {
  const separator = rest.indexOf("]/", start);
  if (separator !== -1) {
    return separator + 1;
  }

  return rest.endsWith("]") && rest.length - 1 >= start ? rest.length : -1;
}

function unescapeName(name: string): string {
  return name.replace(/%(25|5B)/g, (_match, code: string) =>
    code === "25" ? "%" : "["
  );
}
