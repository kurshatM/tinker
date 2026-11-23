// Minimal ESTree helpers on top of acorn. Nodes are handled structurally
// (type + fields) so the scanners stay readable without fighting acorn's
// declaration types.

import { parse as acornParse } from "acorn";

export interface AstNode {
  type: string;
  start: number;
  end: number;
  loc?: { start: { line: number; column: number } };
  [key: string]: unknown;
}

export function parseJs(code: string): { ast: AstNode | null; error?: string } {
  const base = {
    ecmaVersion: "latest" as const,
    locations: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    allowHashBang: true,
  };
  try {
    return { ast: acornParse(code, { ...base, sourceType: "script" }) as unknown as AstNode };
  } catch (scriptErr) {
    try {
      return { ast: acornParse(code, { ...base, sourceType: "module" }) as unknown as AstNode };
    } catch {
      return { ast: null, error: (scriptErr as Error).message };
    }
  }
}

export function isNode(v: unknown): v is AstNode {
  return typeof v === "object" && v !== null && typeof (v as AstNode).type === "string";
}

/** Depth-first walk with the ancestor chain (outermost first). */
export function walk(
  root: AstNode,
  visit: (node: AstNode, ancestors: AstNode[]) => void,
  ancestors: AstNode[] = [],
): void {
  visit(root, ancestors);
  const next = [...ancestors, root];
  for (const key of Object.keys(root)) {
    if (key === "loc" || key === "start" || key === "end" || key === "type") continue;
    const value = root[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) walk(item, visit, next);
    } else if (isNode(value)) {
      walk(value, visit, next);
    }
  }
}

export function line(node: AstNode): number {
  return node.loc?.start.line ?? 0;
}

export function snippet(code: string, node: AstNode, max = 160): string {
  const text = code.slice(node.start, node.end).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The source line(s) a node starts on, for evidence excerpts. */
export function sourceLine(code: string, node: AstNode, max = 200): string {
  const lines = code.split("\n");
  const text = (lines[line(node) - 1] ?? "").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function child(node: AstNode | undefined, key: string): AstNode | undefined {
  const v = node?.[key];
  return isNode(v) ? v : undefined;
}

export function children(node: AstNode | undefined, key: string): AstNode[] {
  const v = node?.[key];
  return Array.isArray(v) ? v.filter(isNode) : [];
}

/** `a.b.c` → "a.b.c"; computed string keys included; anything else → null. */
export function memberPath(node: AstNode | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier") return node.name as string;
  if (node.type === "ThisExpression") return "this";
  if (node.type === "MemberExpression") {
    const obj = memberPath(child(node, "object"));
    const prop = child(node, "property");
    let name: string | null = null;
    if (!node.computed && prop?.type === "Identifier") name = prop.name as string;
    else if (prop?.type === "Literal" && typeof prop.value === "string") name = prop.value;
    if (obj && name) return `${obj}.${name}`;
    if (name) return `?.${name}`;
    return null;
  }
  if (node.type === "CallExpression") {
    const callee = memberPath(child(node, "callee"));
    return callee ? `${callee}()` : null;
  }
  return null;
}

/** Name of the property for `x.prop` / `x["prop"]`, else null. */
export function propertyName(member: AstNode | undefined): string | null {
  if (!member || member.type !== "MemberExpression") return null;
  const prop = child(member, "property");
  if (!member.computed && prop?.type === "Identifier") return prop.name as string;
  if (prop?.type === "Literal" && typeof prop.value === "string") return prop.value;
  return null;
}

export function calleeName(call: AstNode): string | null {
  const callee = child(call, "callee");
  if (!callee) return null;
  if (callee.type === "Identifier") return callee.name as string;
  return propertyName(callee);
}

export function stringValue(node: AstNode | undefined): string | null {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && children(node, "expressions").length === 0) {
    const q = children(node, "quasis")[0];
    return ((q?.value as { cooked?: string } | undefined)?.cooked ?? "") as string;
  }
  return null;
}

export function isFunctionNode(node: AstNode | undefined): boolean {
  return (
    !!node &&
    (node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression" ||
      node.type === "FunctionDeclaration")
  );
}
