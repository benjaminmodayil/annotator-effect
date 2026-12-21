/**
 * A minimal view of the ESTree (with TypeScript extensions) that Vite's
 * parser returns. Offsets are UTF-16 indexes into the parsed code.
 */

export type AstNode = {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [key: string]: unknown;
};

export type Visitor = {
  /** Return `false` to skip the node's children. */
  readonly enter?: (node: AstNode, parent: AstNode | null) => unknown;
  readonly leave?: (node: AstNode, parent: AstNode | null) => void;
};
