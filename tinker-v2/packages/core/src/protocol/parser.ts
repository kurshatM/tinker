// Generic <TAG>…</TAG> extraction primitive.
// All higher-level parsers (generation, verification, sharpening) compose this.
// Pure function, no side effects, no DOM.

import type { ProtocolTag } from "./tags.js";

export interface ExtractTagOptions {
  /** If true, returns null on missing tag rather than the empty string. */
  strict?: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extract the inner text of the first <tag>…</tag> match.
 * Returns "" when missing in non-strict mode, or null in strict mode.
 *
 * Mirrors v1's `extractTag` regex: `<TAG>([\s\S]*?)<\/TAG>` (non-greedy,
 * multiline). Tag names are escaped so callers can pass arbitrary strings.
 */
export function extractTag(
  text: string,
  tagName: ProtocolTag | string,
  opts: ExtractTagOptions = {},
): string | null {
  const re = new RegExp(`<${escapeRegExp(tagName)}>([\\s\\S]*?)<\\/${escapeRegExp(tagName)}>`);
  const m = text.match(re);
  if (m) return m[1] ?? "";
  return opts.strict ? null : "";
}

/** Extract all <tag>…</tag> occurrences (used by sharpening's <ISSUE> list). */
export function extractAllTags(text: string, tagName: ProtocolTag | string): string[] {
  const re = new RegExp(`<${escapeRegExp(tagName)}>([\\s\\S]*?)<\\/${escapeRegExp(tagName)}>`, "g");
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push(m[1] ?? "");
  }
  return out;
}

/**
 * Extract attributes from every opener of `tagName`. For each opener, returns
 * a record of `key -> value` pairs found in `key="value"` form.
 *
 * Used by sharpening to read `<ISSUE severity="…" selector="…">`.
 */
export function extractTagAttributes(
  text: string,
  tagName: ProtocolTag | string,
): Array<Record<string, string>> {
  // Match the opener with its (optional) attribute string, e.g. `<ISSUE foo="bar" baz="qux">`.
  const openerRe = new RegExp(`<${escapeRegExp(tagName)}(\\s+[^>]*)?>`, "g");
  const attrRe = /(\w+)="([^"]*)"/g;
  const out: Array<Record<string, string>> = [];
  let m: RegExpExecArray | null;
  while ((m = openerRe.exec(text)) !== null) {
    const attrs: Record<string, string> = {};
    const attrString = m[1] ?? "";
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(attrString)) !== null) {
      const key = am[1];
      const value = am[2];
      if (key !== undefined && value !== undefined) attrs[key] = value;
    }
    out.push(attrs);
    attrRe.lastIndex = 0;
  }
  return out;
}
