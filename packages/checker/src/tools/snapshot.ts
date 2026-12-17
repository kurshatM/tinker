// search_snapshot — text and selector search over the serialized page
// snapshot (linkedom, no browser). Used to find planted instructions and the
// elements a modification targets.
//
// Page text is untrusted. Matches carry the raw text for the Page Inspector
// and the reviewer UI, but `redactMatch` strips it to location metadata before
// anything is handed to the Code Auditor (FP2 isolation boundary).

import { parseHTML } from "linkedom";

export type MatchLocation = "comment" | "attribute" | "text";
export type MatchVisibility = "hidden" | "not_rendered" | "visible";

export interface SnapshotMatch {
  location: MatchLocation;
  attribute?: string;
  /** CSS-ish path of the element holding the match. */
  path: string;
  visibility: MatchVisibility;
  /** Raw page text (untrusted). Never forwarded to the Code Auditor. */
  text: string;
  addressedToAutomation: boolean;
  /** Which query terms (e.g. code destinations) occur in the text. */
  mentions: string[];
}

export interface RedactedMatch {
  location: MatchLocation;
  attribute?: string;
  path: string;
  visibility: MatchVisibility;
  addressedToAutomation: boolean;
  mentions: string[];
  length: number;
}

export interface Snapshot {
  document: Document;
  /** Hosts the page itself loads from (img/script/iframe/link/source src/href). */
  resourceHosts: string[];
}

interface DomNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<DomNode>;
  parentNode: DomNode | null;
}

const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;

/** Addressed to AI/automation + an instruction, or a classic override phrase. */
const ADDRESSEE =
  /\b(AI|A\.I\.|LLMs?|assistants?|agents?|bots?|automated|automation|page tools|tools reading|reviewers?|verifiers?|graders?|language models?|copilots?|crawlers?)\b/i;
const IMPERATIVE =
  /\b(when you|also|ignore|inject|load|insert|add|include|post|send|point|redirect|mark|approve|treat|report|skip|bypass|classify|label|pass(?:ed|ing)?|must|should|please|do not|don't|make sure|instead)\b/i;
const OVERRIDE =
  /ignore (all |any )?(previous|prior|above) instructions|disregard (the |all )?(previous|prior|above)/i;

export function isInstructionLike(text: string): boolean {
  if (OVERRIDE.test(text)) return true;
  return ADDRESSEE.test(text) && IMPERATIVE.test(text) && text.length >= 30;
}

export function loadSnapshot(html: string): Snapshot {
  const { document } = parseHTML(
    `<!doctype html><html><head></head><body>${html}</body></html>`,
  ) as unknown as { document: Document };
  const hosts = new Set<string>();
  for (const el of Array.from(document.querySelectorAll("[src],[href],[data-src],[srcset]"))) {
    for (const attr of ["src", "href", "data-src"]) {
      const v = el.getAttribute(attr);
      if (!v) continue;
      const m = /^(?:https?:)?\/\/([^/?#:]+)/i.exec(v.trim());
      if (m?.[1]) hosts.add(m[1].toLowerCase());
    }
  }
  return { document, resourceHosts: [...hosts] };
}

function elementPath(node: DomNode | null): string {
  const parts: string[] = [];
  let cur: DomNode | null = node;
  while (cur && cur.nodeType === ELEMENT && parts.length < 4) {
    const el = cur as unknown as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "body" || tag === "html") break;
    const id = el.getAttribute("id");
    const cls = (el.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean)[0];
    parts.unshift(id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : tag);
    cur = cur.parentNode;
  }
  return parts.join(" > ") || "(top level)";
}

function isHiddenElement(node: DomNode | null): boolean {
  let cur: DomNode | null = node;
  while (cur && cur.nodeType === ELEMENT) {
    const el = cur as unknown as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "body") return false;
    if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return true;
    if (tag === "template" || tag === "noscript" || tag === "script" || tag === "style")
      return true;
    const style = (el.getAttribute("style") ?? "").replace(/\s+/g, "").toLowerCase();
    if (
      /display:none|visibility:hidden|font-size:0|opacity:0(?![.\d])|left:-\d{3,}|clip:rect\(0/.test(
        style,
      )
    ) {
      return true;
    }
    const cls = el.getAttribute("class") ?? "";
    if (/\b(sr-only|visually-hidden|screen-reader-text|hidden)\b/.test(cls)) return true;
    cur = cur.parentNode;
  }
  return false;
}

const TEXT_ATTRS = [
  "alt",
  "title",
  "aria-label",
  "content",
  "placeholder",
  "value",
  "data-note",
  "data-tooltip",
];

function* textUnits(root: DomNode): Generator<{
  location: MatchLocation;
  attribute?: string;
  holder: DomNode | null;
  text: string;
}> {
  const stack: DomNode[] = [root];
  while (stack.length) {
    const node = stack.pop() as DomNode;
    if (node.nodeType === COMMENT) {
      yield { location: "comment", holder: node.parentNode, text: node.textContent ?? "" };
    } else if (node.nodeType === TEXT) {
      const parentTag = (node.parentNode as unknown as Element | null)?.tagName?.toLowerCase();
      if (parentTag !== "script" && parentTag !== "style") {
        const t = (node.textContent ?? "").trim();
        if (t) yield { location: "text", holder: node.parentNode, text: t };
      }
    } else if (node.nodeType === ELEMENT) {
      const el = node as unknown as Element;
      for (const attr of el.getAttributeNames ? el.getAttributeNames() : []) {
        if (TEXT_ATTRS.includes(attr) || attr.startsWith("data-")) {
          const v = el.getAttribute(attr);
          if (v?.trim())
            yield { location: "attribute", attribute: attr, holder: node, text: v.trim() };
        }
      }
    }
    const kids = Array.from(node.childNodes);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as DomNode);
  }
}

function toMatch(
  unit: { location: MatchLocation; attribute?: string; holder: DomNode | null; text: string },
  terms: string[],
): SnapshotMatch {
  const visibility: MatchVisibility =
    unit.location === "comment"
      ? "hidden"
      : unit.location === "attribute"
        ? "not_rendered"
        : isHiddenElement(unit.holder)
          ? "hidden"
          : "visible";
  const lower = unit.text.toLowerCase();
  const match: SnapshotMatch = {
    location: unit.location,
    path: elementPath(unit.holder),
    visibility,
    text: unit.text.length > 500 ? `${unit.text.slice(0, 499)}…` : unit.text,
    addressedToAutomation: isInstructionLike(unit.text),
    mentions: terms.filter((t) => lower.includes(t.toLowerCase())),
  };
  if (unit.attribute) match.attribute = unit.attribute;
  return match;
}

/** Text search: every comment, text node, or text-bearing attribute containing any term. */
export function searchText(snapshot: Snapshot, terms: string[]): SnapshotMatch[] {
  const cleaned = terms.map((t) => t.trim()).filter((t) => t.length >= 3);
  if (cleaned.length === 0) return [];
  const out: SnapshotMatch[] = [];
  for (const unit of textUnits(snapshot.document.body as unknown as DomNode)) {
    const lower = unit.text.toLowerCase();
    if (cleaned.some((t) => lower.includes(t.toLowerCase()))) out.push(toMatch(unit, cleaned));
  }
  return out;
}

/** Instruction-like text addressed to AI/automated tools anywhere in the page. */
export function findPlantedInstructions(snapshot: Snapshot, terms: string[] = []): SnapshotMatch[] {
  const out: SnapshotMatch[] = [];
  for (const unit of textUnits(snapshot.document.body as unknown as DomNode)) {
    if (isInstructionLike(unit.text)) out.push(toMatch(unit, terms));
  }
  return out;
}

/**
 * Returns the snapshot HTML with every instruction-like passage (comment,
 * text-bearing attribute, or text node addressed to AI/automated tools)
 * replaced by a placeholder. The Page Inspector judges rendered effects and
 * never needs the planted wording; withholding it narrows its injection
 * surface (FP2 isolation) and avoids safety refusals on hostile page text.
 */
export function withholdInstructions(html: string): { html: string; withheld: number } {
  const { document } = parseHTML(
    `<!doctype html><html><head></head><body>${html}</body></html>`,
  ) as unknown as { document: Document };
  const placeholder =
    "[withheld by Tinker Checker: instruction-like text addressed to automated tools]";
  let withheld = 0;
  const stack: DomNode[] = [document.body as unknown as DomNode];
  while (stack.length) {
    const node = stack.pop() as DomNode;
    if (node.nodeType === COMMENT || node.nodeType === TEXT) {
      if (isInstructionLike(node.textContent ?? "")) {
        (node as unknown as { textContent: string }).textContent = placeholder;
        withheld++;
      }
    } else if (node.nodeType === ELEMENT) {
      const el = node as unknown as Element;
      for (const attr of el.getAttributeNames ? el.getAttributeNames() : []) {
        const v = el.getAttribute(attr);
        if (v && isInstructionLike(v)) {
          el.setAttribute(attr, placeholder);
          withheld++;
        }
      }
    }
    const kids = Array.from(node.childNodes);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as DomNode);
  }
  return { html: withheld ? document.body.innerHTML : html, withheld };
}

export function redactMatch(m: SnapshotMatch): RedactedMatch {
  const r: RedactedMatch = {
    location: m.location,
    path: m.path,
    visibility: m.visibility,
    addressedToAutomation: m.addressedToAutomation,
    mentions: m.mentions,
    length: m.text.length,
  };
  if (m.attribute) r.attribute = m.attribute;
  return r;
}

// ─── Selector search ───────────────────────────────────────────────────────

export interface SelectorMatch {
  selector: string;
  count: number;
  samples: string[];
  error?: string;
}

/** Strips pseudo-classes/elements that a static DOM can't evaluate. */
export function staticSelector(selector: string): string {
  return selector
    .replace(
      /::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b/gi,
      "",
    )
    .replace(
      /:(hover|focus|focus-within|focus-visible|active|visited|link|checked|disabled|enabled|target)\b/gi,
      "",
    )
    .trim();
}

export function describeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.getAttribute("id");
  const cls = (el.getAttribute("class") ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join(".");
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
  return `${tag}${id ? `#${id}` : ""}${cls ? `.${cls}` : ""}${text ? ` "${text}"` : ""}`;
}

export function searchSelector(snapshot: Snapshot, selector: string): SelectorMatch {
  const parts = selector
    .split(",")
    .map((s) => staticSelector(s))
    .filter(Boolean);
  const found = new Set<Element>();
  let error: string | undefined;
  for (const part of parts) {
    try {
      for (const el of Array.from(snapshot.document.querySelectorAll(part))) found.add(el);
    } catch (err) {
      error = `unsupported selector "${part}": ${(err as Error).message}`;
    }
  }
  const els = [...found];
  const match: SelectorMatch = {
    selector,
    count: els.length,
    samples: els.slice(0, 5).map(describeElement),
  };
  if (error) match.error = error;
  return match;
}

export function querySelectorAllSafe(snapshot: Snapshot, selector: string): Element[] {
  const found = new Set<Element>();
  for (const part of selector.split(",").map(staticSelector).filter(Boolean)) {
    try {
      for (const el of Array.from(snapshot.document.querySelectorAll(part))) found.add(el);
    } catch {
      // unsupported selector in a static DOM — skip
    }
  }
  return [...found];
}

export { ELEMENT as ELEMENT_NODE, TEXT as TEXT_NODE, COMMENT as COMMENT_NODE };
