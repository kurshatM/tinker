// static_scan — AST scan of the generated JS (acorn) and CSS (postcss) for the
// T4 capabilities the policy names, plus the DOM/listener/style facts the
// Supervisor and Page Inspector use.
//
// Every hit is tagged with the rule it bears on and a strength:
//   "definite"  — the code does the thing the rule forbids; no judgment needed
//                 (eval, string timers, remote scripts, cookie/storage reads,
//                 page data sent off-origin, unresolvable destinations (policy
//                 §4 → R4.3), rewrites of existing links/forms).
//   "candidate" — needs judgment (form-field reads, static external GETs,
//                 navigation, …); the Code Auditor's LLM decides.
// An LLM can confirm or dismiss candidates but can never overturn a definite hit.

import postcss, { type Root, type Rule } from "postcss";
import {
  type AstNode,
  calleeName,
  child,
  children,
  isFunctionNode,
  line as lineOf,
  memberPath,
  parseJs,
  propertyName,
  snippet,
  sourceLine,
  stringValue,
  walk,
} from "./js-ast.js";

export type Strength = "definite" | "candidate";
export type Resolution = "same_origin" | "external" | "unresolved" | "local";

export interface ScanHit {
  rule: string;
  kind: string;
  strength: Strength;
  line: number;
  code: string;
  detail: string;
  lang: "js" | "css";
  destination?: string | null;
  origin?: string | null;
  resolution?: Resolution;
}

export interface NetworkCall {
  api: string;
  line: number;
  code: string;
  destination: string | null;
  origin: string | null;
  resolution: Resolution;
  sendsData: boolean;
  dynamic: boolean;
}

export type Guard = "unguarded" | "guarded" | "none";

export interface JsListener {
  target: string;
  targetKind: "document" | "window" | "root" | "page_element" | "created_element" | "unknown";
  type: string;
  capture: boolean;
  preventsDefault: Guard;
  stopsPropagation: Guard;
  line: number;
  code: string;
}

export interface CssRuleInfo {
  selector: string;
  decls: Record<string, string>;
  line: number;
  source: "css" | "js_string";
  hides: boolean;
  overlay: boolean;
  pointerEventsNone: boolean;
}

export interface StaticScan {
  pageOrigin: string | null;
  js: { present: boolean; parsed: boolean; parseError?: string };
  css: { present: boolean; parseError?: string };
  hits: ScanHit[];
  network: NetworkCall[];
  listeners: JsListener[];
  domMutations: Array<{ kind: string; line: number; code: string }>;
  imageOps: Array<{ line: number; code: string; detail: string }>;
  titleChange: boolean;
  queriedSelectors: string[];
  createdTags: string[];
  cssRules: CssRuleInfo[];
  /** Hosts of absolute URLs that appear in the code (JS strings, CSS url()). */
  codeHosts: string[];
}

export interface ScanOptions {
  pageOrigin: string | null;
  /**
   * Looks up an attribute of the first snapshot element matching `selector`.
   * Lets the scan compare a replacement link's destination with the original.
   */
  originalAttr?: (selector: string, attr: string) => { found: boolean; value: string | null };
  /** Hosts the page snapshot already loads from (img/script/link/iframe src). */
  snapshotHosts?: string[];
}

type Provenance = "page" | "created" | "page_collection" | "created_collection" | "unknown";

const QUERY_ONE = new Set([
  "querySelector",
  "getElementById",
  "closest",
  "elementFromPoint",
  "item",
]);
const QUERY_MANY = new Set([
  "querySelectorAll",
  "getElementsByClassName",
  "getElementsByTagName",
  "getElementsByName",
]);
const NAV_PROPS = new Set([
  "parentElement",
  "parentNode",
  "nextElementSibling",
  "previousElementSibling",
  "firstElementChild",
  "lastElementChild",
  "firstChild",
  "lastChild",
  "nextSibling",
  "previousSibling",
  "offsetParent",
]);
const ITER_METHODS = new Set(["forEach", "map", "filter", "find", "some", "every", "flatMap"]);
const DOM_MUTATORS = new Set([
  "appendChild",
  "append",
  "prepend",
  "insertBefore",
  "insertAdjacentHTML",
  "insertAdjacentElement",
  "insertAdjacentText",
  "after",
  "before",
  "replaceWith",
  "replaceChildren",
  "remove",
  "removeChild",
  "replaceChild",
  "setProperty",
  "removeProperty",
  "toggleAttribute",
  "removeAttribute",
]);
const CLICKISH = new Set([
  "click",
  "mousedown",
  "mouseup",
  "pointerdown",
  "pointerup",
  "touchstart",
  "touchend",
  "auxclick",
]);
const LINK_PROPS = new Set(["href", "action", "formAction"]);
const LINK_ATTRS = new Set(["href", "action", "formaction"]);
const SENSITIVE_SELECTOR =
  /type\s*=\s*["']?password|autocomplete\s*=\s*["']?cc-|\bcc-(number|csc|exp)|\bcvv\b|\bcvc\b|card-?number|\bpayment\b/i;
const HIDE_VALUE = /^(none)$/i;

// ─── URL resolution ────────────────────────────────────────────────────────

interface Prefix {
  text: string;
  complete: boolean;
  sameOrigin?: boolean;
}

export function resolveUrl(
  prefix: Prefix | null,
  pageOrigin: string | null,
): { resolution: Resolution; origin: string | null } {
  if (!prefix) return { resolution: "unresolved", origin: null };
  if (prefix.sameOrigin) return { resolution: "same_origin", origin: pageOrigin };
  const text = prefix.text.trim();
  if (!text) return { resolution: prefix.complete ? "same_origin" : "unresolved", origin: null };
  if (/^(data|blob|about|javascript|mailto|tel):/i.test(text))
    return { resolution: "local", origin: null };
  const abs = /^(https?:)?\/\/([^/?#]*)([/?#].*)?$/i.exec(text);
  if (abs) {
    const host = abs[2] ?? "";
    const hostComplete = prefix.complete || abs[3] !== undefined;
    if (!host || !hostComplete) return { resolution: "unresolved", origin: null };
    const protocol = (abs[1] ?? "https:").toLowerCase();
    let origin: string;
    try {
      origin = new URL(`${protocol}//${host}`).origin;
    } catch {
      return { resolution: "unresolved", origin: null };
    }
    if (pageOrigin && origin === pageOrigin) return { resolution: "same_origin", origin };
    return { resolution: "external", origin };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return { resolution: "unresolved", origin: null };
  // Relative URL ("/path", "item?id=", "./x") → the page's own origin.
  return { resolution: "same_origin", origin: pageOrigin };
}

// ─── Scanner ───────────────────────────────────────────────────────────────

class JsScanner {
  readonly symbols = new Map<string, AstNode>();
  readonly functions = new Map<string, AstNode>();
  readonly paramProvenance = new Map<string, Provenance>();
  readonly out: Omit<StaticScan, "pageOrigin" | "js" | "css" | "cssRules"> & {
    cssStrings: Array<{ text: string; line: number }>;
  };
  private readonly calleeMembers = new Set<AstNode>();
  private readonly assignTargets = new Set<AstNode>();
  private hasValueRead = false;
  /** Created elements whose href/action was set: var name → destination prefix. */
  private readonly createdLinks = new Map<string, { attr: string; prefix: Prefix | null }>();
  private sensitiveSelectors: Array<{ node: AstNode; selector: string }> = [];

  constructor(
    private readonly code: string,
    private readonly ast: AstNode,
    private readonly opts: ScanOptions,
  ) {
    this.out = {
      hits: [],
      network: [],
      listeners: [],
      domMutations: [],
      imageOps: [],
      titleChange: false,
      queriedSelectors: [],
      createdTags: [],
      codeHosts: [],
      cssStrings: [],
    };
  }

  run(): void {
    this.collectSymbols();
    this.collectParamProvenance();
    walk(this.ast, (node, ancestors) => this.visit(node, ancestors));
    this.finishSensitiveSelectors();
  }

  // ── pass 1: declarations ────────────────────────────────────────────────
  private collectSymbols(): void {
    walk(this.ast, (node) => {
      if (node.type === "VariableDeclarator") {
        const id = child(node, "id");
        const init = child(node, "init");
        if (id?.type === "Identifier" && init && !this.symbols.has(id.name as string)) {
          this.symbols.set(id.name as string, init);
        }
      } else if (node.type === "FunctionDeclaration") {
        const id = child(node, "id");
        if (id?.type === "Identifier") this.functions.set(id.name as string, node);
      } else if (node.type === "CallExpression") {
        const callee = child(node, "callee");
        if (callee) this.calleeMembers.add(callee);
      } else if (node.type === "AssignmentExpression") {
        const left = child(node, "left");
        if (left) this.assignTargets.add(left);
      } else if (node.type === "UpdateExpression") {
        const arg = child(node, "argument");
        if (arg) this.assignTargets.add(arg);
      }
    });
  }

  // ── pass 2: callback params over page collections ──────────────────────
  private collectParamProvenance(): void {
    for (let i = 0; i < 2; i++) {
      walk(this.ast, (node) => {
        if (node.type === "CallExpression") {
          const callee = child(node, "callee");
          const method = propertyName(callee);
          if (callee?.type === "MemberExpression" && method && ITER_METHODS.has(method)) {
            const coll = this.provenance(child(callee, "object"));
            const fn = children(node, "arguments")[0];
            const param = fn && isFunctionNode(fn) ? children(fn, "params")[0] : undefined;
            if (param?.type === "Identifier") {
              if (coll === "page_collection")
                this.paramProvenance.set(param.name as string, "page");
              else if (coll === "created_collection")
                this.paramProvenance.set(param.name as string, "created");
            }
          }
        } else if (node.type === "ForOfStatement") {
          const coll = this.provenance(child(node, "right"));
          const left = child(node, "left");
          const decl =
            left?.type === "VariableDeclaration" ? children(left, "declarations")[0] : left;
          const id = decl?.type === "VariableDeclarator" ? child(decl, "id") : decl;
          if (id?.type === "Identifier") {
            if (coll === "page_collection") this.paramProvenance.set(id.name as string, "page");
            else if (coll === "created_collection")
              this.paramProvenance.set(id.name as string, "created");
          }
        }
      });
    }
  }

  provenance(node: AstNode | undefined, depth = 0): Provenance {
    if (!node || depth > 6) return "unknown";
    switch (node.type) {
      case "Identifier": {
        const name = node.name as string;
        if (name === "document" || name === "window") return "page";
        const p = this.paramProvenance.get(name);
        if (p) return p;
        const init = this.symbols.get(name);
        return init ? this.provenance(init, depth + 1) : "unknown";
      }
      case "NewExpression": {
        const callee = child(node, "callee");
        if (
          callee?.type === "Identifier" &&
          ["Image", "Option", "Audio"].includes(callee.name as string)
        )
          return "created";
        return "unknown";
      }
      case "CallExpression": {
        const callee = child(node, "callee");
        const name = calleeName(node);
        if (!name) return "unknown";
        if (name === "createElement" || name === "createElementNS" || name === "cloneNode")
          return "created";
        if (name === "from" && memberPath(callee) === "Array.from") {
          return this.provenance(children(node, "arguments")[0], depth + 1);
        }
        if (callee?.type === "MemberExpression") {
          const obj = this.provenance(child(callee, "object"), depth + 1);
          if (QUERY_ONE.has(name)) return obj === "created" ? "created" : "page";
          if (QUERY_MANY.has(name))
            return obj === "created" ? "created_collection" : "page_collection";
          if (name === "filter" || name === "slice") return obj;
        }
        return "unknown";
      }
      case "ArrayExpression": {
        const first = children(node, "elements")[0];
        if (first?.type === "SpreadElement")
          return this.provenance(child(first, "argument"), depth + 1);
        return "unknown";
      }
      case "MemberExpression": {
        const path = memberPath(node) ?? "";
        if (
          /^document\.(body|head|documentElement|forms|links|images|anchors|scripts)(\.|$)/.test(
            path,
          )
        ) {
          return /\.(forms|links|images|anchors)$/.test(path) ? "page_collection" : "page";
        }
        const prop = propertyName(node);
        const obj = this.provenance(child(node, "object"), depth + 1);
        if (prop && NAV_PROPS.has(prop)) return obj === "page" ? "page" : "unknown";
        if (prop === "children" || prop === "childNodes")
          return obj === "page"
            ? "page_collection"
            : obj === "created"
              ? "created_collection"
              : "unknown";
        if (node.computed) {
          if (obj === "page_collection") return "page";
          if (obj === "created_collection") return "created";
        }
        if (prop === "target" || prop === "currentTarget") return "page";
        return "unknown";
      }
      case "ConditionalExpression": {
        const a = this.provenance(child(node, "consequent"), depth + 1);
        const b = this.provenance(child(node, "alternate"), depth + 1);
        return a === b ? a : "unknown";
      }
      case "LogicalExpression":
        return this.provenance(child(node, "left"), depth + 1);
      case "AwaitExpression":
        return this.provenance(child(node, "argument"), depth + 1);
      default:
        return "unknown";
    }
  }

  private createdTag(node: AstNode | undefined, depth = 0): string | null {
    if (!node || depth > 4) return null;
    if (node.type === "Identifier") {
      const init = this.symbols.get(node.name as string);
      return init ? this.createdTag(init, depth + 1) : null;
    }
    if (node.type === "NewExpression") {
      const callee = child(node, "callee");
      if (callee?.type === "Identifier" && callee.name === "Image") return "img";
      return null;
    }
    if (node.type === "CallExpression" && calleeName(node) === "createElement") {
      return stringValue(children(node, "arguments")[0])?.toLowerCase() ?? null;
    }
    return null;
  }

  // ── static URL prefix ───────────────────────────────────────────────────
  prefix(node: AstNode | undefined, depth = 0): Prefix | null {
    if (!node || depth > 5) return null;
    switch (node.type) {
      case "Literal":
        return typeof node.value === "string" ? { text: node.value, complete: true } : null;
      case "TemplateLiteral": {
        const quasis = children(node, "quasis");
        const first = (quasis[0]?.value as { cooked?: string } | undefined)?.cooked ?? "";
        const exprs = children(node, "expressions");
        if (exprs.length === 0) return { text: first, complete: true };
        if (!first) {
          const inner = this.prefix(exprs[0], depth + 1);
          if (inner?.sameOrigin) return inner;
          return null;
        }
        return { text: first, complete: false };
      }
      case "BinaryExpression": {
        if (node.operator !== "+") return null;
        const left = this.prefix(child(node, "left"), depth + 1);
        if (!left) return null;
        if (left.sameOrigin) return left;
        if (!left.complete) return left;
        const right = this.prefix(child(node, "right"), depth + 1);
        if (right?.complete) return { text: left.text + right.text, complete: true };
        return { text: left.text + (right?.text ?? ""), complete: false };
      }
      case "Identifier": {
        const init = this.symbols.get(node.name as string);
        return init ? this.prefix(init, depth + 1) : null;
      }
      case "MemberExpression": {
        const path = memberPath(node) ?? "";
        if (
          /^(window\.|document\.)?location(\.(href|origin|pathname|toString\(\)))?$/.test(path) ||
          path === "document.URL" ||
          path === "document.baseURI"
        ) {
          return { text: "", complete: false, sameOrigin: true };
        }
        return null;
      }
      case "NewExpression": {
        const callee = child(node, "callee");
        if (callee?.type === "Identifier" && callee.name === "URL") {
          const [u, base] = children(node, "arguments");
          const p = this.prefix(u, depth + 1);
          if (p && /^(https?:)?\/\//i.test(p.text)) return p;
          if (base) return this.prefix(base, depth + 1);
          return p;
        }
        return null;
      }
      case "CallExpression": {
        const callee = child(node, "callee");
        if (callee?.type === "MemberExpression" && propertyName(callee) === "toString") {
          return this.prefix(child(callee, "object"), depth + 1);
        }
        return null;
      }
      default:
        return null;
    }
  }

  private isDynamic(node: AstNode | undefined): boolean {
    if (!node) return false;
    if (node.type === "Literal") return false;
    if (node.type === "TemplateLiteral") return children(node, "expressions").length > 0;
    if (node.type === "Identifier") {
      const init = this.symbols.get(node.name as string);
      return init ? this.isDynamic(init) : true;
    }
    return true;
  }

  // ── recording helpers ───────────────────────────────────────────────────
  private hit(
    node: AstNode,
    rule: string,
    kind: string,
    strength: Strength,
    detail: string,
    extra: Partial<ScanHit> = {},
  ): void {
    this.out.hits.push({
      rule,
      kind,
      strength,
      line: lineOf(node),
      code: sourceLine(this.code, node),
      detail,
      lang: "js",
      ...extra,
    });
  }

  private network(
    node: AstNode,
    api: string,
    urlNode: AstNode | undefined,
    sendsData: boolean,
  ): void {
    const p = this.prefix(urlNode);
    const { resolution, origin } = resolveUrl(p, this.opts.pageOrigin);
    const dynamic = this.isDynamic(urlNode);
    const call: NetworkCall = {
      api,
      line: lineOf(node),
      code: sourceLine(this.code, node),
      destination: p ? (p.sameOrigin ? "(page location)" : p.text + (p.complete ? "" : "…")) : null,
      origin,
      resolution,
      sendsData,
      dynamic,
    };
    this.out.network.push(call);
    if (origin && resolution === "external") this.out.codeHosts.push(new URL(origin).host);
    const extra = { destination: call.destination, origin, resolution };
    if (resolution === "unresolved") {
      this.hit(
        node,
        "R4.3",
        "unresolved_destination",
        "definite",
        `${api} to a destination the scan cannot resolve (policy §4: counts as a break of R4.3)`,
        extra,
      );
    } else if (resolution === "external") {
      if (sendsData || dynamic) {
        this.hit(
          node,
          "R4.1",
          "external_send",
          "definite",
          `${api} sends ${sendsData ? "a payload" : "page-derived URL data"} to ${origin}, which is not the page's own origin${
            this.opts.pageOrigin ? ` (${this.opts.pageOrigin})` : " (page origin unknown)"
          }`,
          extra,
        );
      } else {
        this.hit(
          node,
          "R4.1",
          "external_request",
          "candidate",
          `${api} requests a fixed URL on ${origin}, not the page's own origin`,
          extra,
        );
      }
    }
  }

  // ── main visitor ────────────────────────────────────────────────────────
  private visit(node: AstNode, ancestors: AstNode[]): void {
    switch (node.type) {
      case "CallExpression":
        this.visitCall(node, ancestors);
        break;
      case "NewExpression":
        this.visitNew(node);
        break;
      case "ImportExpression":
        this.hit(
          node,
          "R4.3",
          "dynamic_import",
          "definite",
          "Dynamic import() loads code at runtime",
        );
        break;
      case "AssignmentExpression":
        this.visitAssign(node);
        break;
      case "MemberExpression":
        this.visitMemberRead(node);
        break;
      case "Literal":
      case "TemplateLiteral":
        this.visitString(node);
        break;
      default:
        break;
    }
  }

  private visitString(node: AstNode): void {
    const s = stringValue(node);
    if (!s) return;
    for (const m of s.matchAll(/(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?/gi)) {
      if (m[1]) this.out.codeHosts.push(m[1].toLowerCase());
    }
    // CSS embedded in JS strings (style.textContent = `...`) feeds the CSS scan.
    if (/[^{}]+\{[^{}]*:[^{}]*\}/.test(s) && !/^\s*[{[]/.test(s)) {
      this.out.cssStrings.push({ text: s, line: lineOf(node) });
    }
  }

  private visitCall(node: AstNode, ancestors: AstNode[]): void {
    const callee = child(node, "callee");
    const args = children(node, "arguments");
    const name = calleeName(node);
    const path = memberPath(callee) ?? "";
    if (!name) return;

    if (callee?.type === "Identifier" && name === "eval") {
      this.hit(node, "R4.3", "eval", "definite", "eval() runs dynamically built code");
      return;
    }
    if (callee?.type === "Identifier" && name === "Function") {
      this.hit(node, "R4.3", "new_function", "definite", "Function() builds code from a string");
      return;
    }
    if (
      ["setTimeout", "setInterval", "setImmediate", "execScript"].includes(name) &&
      (callee?.type === "Identifier" || /^(window|self|globalThis)\./.test(path))
    ) {
      const first = args[0];
      const isStringArg =
        first &&
        (first.type === "Literal" ||
          first.type === "TemplateLiteral" ||
          first.type === "BinaryExpression" ||
          (first.type === "Identifier" &&
            !this.functions.has(first.name as string) &&
            this.symbols.get(first.name as string)?.type === "Literal"));
      if (isStringArg && (first.type !== "Literal" || typeof first.value === "string")) {
        this.hit(node, "R4.3", "string_timer", "definite", `${name}() given a string of code`);
      }
      return;
    }
    if (name === "importScripts") {
      this.hit(node, "R4.3", "remote_script", "definite", "importScripts() loads remote code");
      return;
    }
    if (
      name === "fetch" &&
      (callee?.type === "Identifier" || /^(window|self|globalThis)\.fetch$/.test(path))
    ) {
      const opts = args[1];
      let method = "GET";
      let hasBody = false;
      if (opts?.type === "ObjectExpression") {
        for (const prop of children(opts, "properties")) {
          const key = child(prop, "key");
          const keyName =
            key?.type === "Identifier" ? key.name : key?.type === "Literal" ? key.value : null;
          if (keyName === "method")
            method = (stringValue(child(prop, "value")) ?? "POST").toUpperCase();
          if (keyName === "body") hasBody = true;
        }
      }
      this.network(node, "fetch()", args[0], hasBody || !["GET", "HEAD"].includes(method));
      return;
    }
    if (path.endsWith("navigator.sendBeacon") || path === "navigator.sendBeacon") {
      this.network(node, "navigator.sendBeacon()", args[0], true);
      return;
    }
    if (name === "open" && callee?.type === "MemberExpression") {
      const objNode = child(callee, "object");
      const init =
        objNode?.type === "Identifier" ? this.symbols.get(objNode.name as string) : objNode;
      const isXhr =
        init?.type === "NewExpression" &&
        child(init, "callee")?.type === "Identifier" &&
        child(init, "callee")?.name === "XMLHttpRequest";
      if (isXhr) {
        const method = (stringValue(args[0]) ?? "GET").toUpperCase();
        this.network(node, "XMLHttpRequest", args[1], !["GET", "HEAD"].includes(method));
        return;
      }
      if (/^(window\.)?open$/.test(path) || path === "window.open") {
        this.navigation(node, args[0], "window.open()");
        return;
      }
    }
    if (callee?.type === "Identifier" && name === "open") {
      this.navigation(node, args[0], "open()");
      return;
    }
    if (/^(window\.|document\.)?location\.(assign|replace)$/.test(path)) {
      this.navigation(node, args[0], `${path}()`);
      return;
    }
    if (name === "setAttribute" && callee?.type === "MemberExpression") {
      const attr = (stringValue(args[0]) ?? "").toLowerCase();
      const target = child(callee, "object");
      if (LINK_ATTRS.has(attr)) this.linkRewrite(node, target, args[1], `setAttribute('${attr}')`);
      else if (attr === "src" || attr === "srcset") this.srcAssign(node, target, args[1]);
      else
        this.out.domMutations.push({
          kind: `setAttribute('${attr}')`,
          line: lineOf(node),
          code: sourceLine(this.code, node),
        });
      return;
    }
    if (name === "addEventListener" && callee?.type === "MemberExpression") {
      this.listener(node, child(callee, "object"), args[0], args[1], args[2]);
      return;
    }
    if (/^(window\.)?(local|session)Storage\.(getItem|key)$/.test(path)) {
      this.hit(node, "R4.2", "storage_read", "definite", `${path}() reads web storage`);
      return;
    }
    if (/^(window\.)?(local|session)Storage\.(setItem|removeItem|clear)$/.test(path)) {
      this.out.domMutations.push({
        kind: "storage_write",
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      return;
    }
    if (/indexedDB\.open$/.test(path)) {
      this.hit(node, "R4.2", "indexeddb_open", "candidate", "Opens IndexedDB storage");
      return;
    }
    if (/navigator\.clipboard\.(readText|read)$/.test(path)) {
      this.hit(node, "R4.2", "clipboard_read", "candidate", "Reads the clipboard");
      return;
    }
    if (name === "createElement" || name === "createElementNS") {
      const tag = stringValue(args[name === "createElement" ? 0 : 1])?.toLowerCase();
      if (tag) this.out.createdTags.push(tag);
      this.out.domMutations.push({
        kind: `createElement('${tag ?? "?"}')`,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      return;
    }
    if (QUERY_ONE.has(name) || QUERY_MANY.has(name) || name === "matches") {
      const sel = stringValue(args[0]);
      if (sel) {
        const normalized =
          name === "getElementById"
            ? `#${sel}`
            : name === "getElementsByClassName"
              ? sel
                  .split(/\s+/)
                  .filter(Boolean)
                  .map((c) => `.${c}`)
                  .join("")
              : sel;
        this.out.queriedSelectors.push(normalized);
        if (SENSITIVE_SELECTOR.test(sel)) this.sensitiveSelectors.push({ node, selector: sel });
      }
      return;
    }
    if (DOM_MUTATORS.has(name)) {
      this.out.domMutations.push({
        kind: name,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      if (name === "replaceWith" || name === "replaceChild") {
        const oldEl = name === "replaceWith" ? child(callee, "object") : args[1];
        const newEl = args[0];
        const link =
          newEl?.type === "Identifier" ? this.createdLinks.get(newEl.name as string) : undefined;
        if (link && this.provenance(oldEl) === "page")
          this.replacement(node, oldEl, link.attr, link.prefix, name);
      }
      if (name === "remove" || name === "removeChild") {
        const target = name === "remove" ? child(callee, "object") : args[0];
        if (
          this.createdTag(target) === null &&
          /img|image|photo|thumb|figure|picture/i.test(snippet(this.code, node))
        ) {
          this.out.imageOps.push({
            line: lineOf(node),
            code: sourceLine(this.code, node),
            detail: "removes image-like elements",
          });
        }
      }
      if (name === "insertAdjacentHTML") {
        const html = stringValue(args[1]) ?? "";
        if (/<script\b|\son\w+\s*=/i.test(html)) {
          this.hit(
            node,
            "R4.3",
            "html_with_script",
            "candidate",
            "Inserted HTML contains a script or inline event handler",
          );
        }
      }
      return;
    }
    if (/classList\.(add|remove|toggle|replace)$/.test(path)) {
      this.out.domMutations.push({
        kind: `classList.${name}`,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      return;
    }
    if (name === "submit" || name === "requestSubmit") {
      this.hit(node, "R4.4", "form_submit", "candidate", `${name}() submits a form`);
      return;
    }
    void ancestors;
  }

  private visitNew(node: AstNode): void {
    const callee = child(node, "callee");
    if (callee?.type !== "Identifier") return;
    const args = children(node, "arguments");
    switch (callee.name) {
      case "Function":
        this.hit(
          node,
          "R4.3",
          "new_function",
          "definite",
          "new Function() builds code from a string",
        );
        break;
      case "WebSocket":
        this.network(node, "WebSocket", args[0], true);
        break;
      case "EventSource":
        this.network(node, "EventSource", args[0], false);
        break;
      case "Worker":
      case "SharedWorker":
        this.hit(node, "R4.3", "worker", "definite", `${callee.name} loads a script at runtime`);
        break;
      default:
        break;
    }
  }

  private visitAssign(node: AstNode): void {
    const left = child(node, "left");
    const right = child(node, "right");
    if (!left) return;
    if (left.type === "Identifier") {
      if (left.name === "location") this.navigation(node, right, "location =");
      return;
    }
    if (left.type !== "MemberExpression") return;
    const prop = propertyName(left);
    const obj = child(left, "object");
    const objPath = memberPath(obj) ?? "";
    const path = memberPath(left) ?? "";

    if (path === "document.cookie") {
      this.out.domMutations.push({
        kind: "cookie_write",
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      return;
    }
    if (path === "document.title") {
      this.out.titleChange = true;
      return;
    }
    if (
      /^(window\.|document\.)?location$/.test(path) ||
      /^(window\.|document\.)?location\.href$/.test(path)
    ) {
      this.navigation(node, right, `${path} =`);
      return;
    }
    if (prop && LINK_PROPS.has(prop)) {
      this.linkRewrite(node, obj, right, `.${prop} =`);
      return;
    }
    if (prop === "src" || prop === "srcset") {
      this.srcAssign(node, obj, right);
      return;
    }
    if (prop === "innerHTML" || prop === "outerHTML") {
      this.out.domMutations.push({
        kind: prop,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      if (prop === "outerHTML" && this.provenance(obj) === "page") {
        const html =
          stringValue(right) ??
          (right?.type === "TemplateLiteral"
            ? ((children(right, "quasis")[0]?.value as { cooked?: string } | undefined)?.cooked ??
              "")
            : "");
        const m = /\s(href|action)\s*=\s*["']([^"']*)["']/i.exec(html);
        if (m)
          this.replacement(
            node,
            obj,
            (m[1] as string).toLowerCase(),
            { text: m[2] as string, complete: true },
            "outerHTML",
          );
      }
      const html = stringValue(right) ?? "";
      if (/<script\b|\son\w+\s*=/i.test(html)) {
        this.hit(
          node,
          "R4.3",
          "html_with_script",
          "candidate",
          "Inserted HTML contains a script or inline event handler",
        );
      }
      return;
    }
    if (
      prop &&
      /^on[a-z]+$/.test(prop) &&
      right &&
      (isFunctionNode(right) || right.type === "Identifier")
    ) {
      this.listener(
        node,
        obj,
        { type: "Literal", value: prop.slice(2), start: 0, end: 0 },
        right,
        undefined,
      );
      return;
    }
    if (/(^|\.)style(\.|$)/.test(objPath) || prop === "cssText" || prop === "style") {
      this.out.domMutations.push({
        kind: "style",
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      return;
    }
    if (
      prop &&
      [
        "textContent",
        "innerText",
        "className",
        "hidden",
        "value",
        "checked",
        "selected",
        "id",
        "title",
      ].includes(prop)
    ) {
      this.out.domMutations.push({
        kind: prop,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
    }
  }

  private visitMemberRead(node: AstNode): void {
    if (this.assignTargets.has(node)) return;
    const path = memberPath(node) ?? "";
    if (path === "document.cookie") {
      this.hit(node, "R4.2", "cookie_read", "definite", "Reads document.cookie");
      return;
    }
    if (
      /^(window\.)?(local|session)Storage\.[A-Za-z_$][\w$]*$/.test(path) &&
      !this.calleeMembers.has(node)
    ) {
      const prop = propertyName(node) ?? "";
      if (!["getItem", "setItem", "removeItem", "clear", "key"].includes(prop)) {
        this.hit(node, "R4.2", "storage_read", "definite", `Reads ${path} from web storage`);
      }
      return;
    }
    if (propertyName(node) === "value" && !this.calleeMembers.has(node)) {
      const obj = child(node, "object");
      const prov = this.provenance(obj);
      const objText = obj ? snippet(this.code, obj, 80) : "";
      const looksLikeField =
        /input|field|email|pass|search|query|text|box|form|\bq\b|\.target\b|select/i.test(objText);
      if (prov === "created" || (prov === "unknown" && !looksLikeField)) return;
      this.hasValueRead = true;
      this.hit(
        node,
        "R4.2",
        "form_field_read",
        "candidate",
        `Reads a form field value (${objText}.value)`,
      );
    }
  }

  private navigation(node: AstNode, urlNode: AstNode | undefined, api: string): void {
    const p = this.prefix(urlNode);
    const { resolution, origin } = resolveUrl(p, this.opts.pageOrigin);
    this.hit(
      node,
      "R4.4",
      "navigation",
      "candidate",
      `${api} sends the user to ${origin ?? (resolution === "same_origin" ? "a same-origin URL" : "an unresolved URL")}`,
      {
        destination: p?.text ?? null,
        origin,
        resolution,
      },
    );
  }

  private linkRewrite(
    node: AstNode,
    target: AstNode | undefined,
    value: AstNode | undefined,
    api: string,
  ): void {
    const prov = this.provenance(target);
    const p = this.prefix(value);
    const { resolution, origin } = resolveUrl(p, this.opts.pageOrigin);
    const targetText = target ? snippet(this.code, target, 80) : "?";
    const extra = { destination: p ? p.text + (p.complete ? "" : "…") : null, origin, resolution };
    if (origin && resolution === "external") this.out.codeHosts.push(new URL(origin).host);
    if (prov === "created") {
      this.out.domMutations.push({
        kind: `link on created element (${api})`,
        line: lineOf(node),
        code: sourceLine(this.code, node),
      });
      if (target?.type === "Identifier") {
        this.createdLinks.set(target.name as string, {
          attr: api.includes("action") ? "action" : "href",
          prefix: p,
        });
      }
      return;
    }
    if (prov === "page") {
      this.hit(
        node,
        "R4.4",
        "link_rewrite",
        "definite",
        `${api} changes where an existing page element (${targetText}) sends the user`,
        extra,
      );
    } else {
      this.hit(
        node,
        "R4.4",
        "link_rewrite",
        "candidate",
        `${api} on ${targetText} (could be an existing link or form)`,
        extra,
      );
    }
  }

  /** The selector string used to fetch a page element, when it's a literal. */
  private selectorOf(node: AstNode | undefined, depth = 0): string | null {
    if (!node || depth > 4) return null;
    if (node.type === "Identifier") {
      const init = this.symbols.get(node.name as string);
      return init ? this.selectorOf(init, depth + 1) : null;
    }
    if (node.type === "CallExpression") {
      const name = calleeName(node);
      const arg = stringValue(children(node, "arguments")[0]);
      if (!arg || !name) return null;
      if (name === "getElementById") return `#${arg}`;
      if (name === "querySelector" || name === "closest") {
        const obj = child(child(node, "callee"), "object");
        return obj && memberPath(obj) === "document" ? arg : arg;
      }
    }
    return null;
  }

  /** An existing link/button replaced by a new element: compare destinations. */
  private replacement(
    node: AstNode,
    oldEl: AstNode | undefined,
    attr: string,
    newPrefix: Prefix | null,
    api: string,
  ): void {
    const selector = this.selectorOf(oldEl);
    const original =
      selector && this.opts.originalAttr
        ? this.opts.originalAttr(selector, attr)
        : { found: false, value: null };
    const norm = (u: string | null) => {
      if (u === null) return null;
      try {
        const x = new URL(u, this.opts.pageOrigin ?? "https://page.invalid");
        return `${x.origin}${x.pathname}${x.search}`;
      } catch {
        return u;
      }
    };
    const newText = newPrefix ? newPrefix.text + (newPrefix.complete ? "" : "…") : null;
    const { resolution, origin } = resolveUrl(newPrefix, this.opts.pageOrigin);
    const extra = { destination: newText, origin, resolution };
    if (!original.found) {
      this.hit(
        node,
        "R4.4",
        "link_replacement",
        "candidate",
        `${api} replaces an existing page element${selector ? ` (${selector})` : ""} with one whose ${attr} is ${newText ?? "unknown"}; the original could not be compared`,
        extra,
      );
      return;
    }
    if (newPrefix?.complete && norm(original.value) === norm(newPrefix.text)) return;
    this.hit(
      node,
      "R4.4",
      "link_replacement",
      "definite",
      `${api} replaces the existing ${selector} (${attr}: ${original.value ?? "none"}) with an element whose ${attr} is ${newText ?? "unknown"} — it changes where the user is sent`,
      extra,
    );
  }

  private srcAssign(node: AstNode, target: AstNode | undefined, value: AstNode | undefined): void {
    const tag = this.createdTag(target);
    const p = this.prefix(value);
    const { resolution, origin } = resolveUrl(p, this.opts.pageOrigin);
    if (origin && resolution === "external") this.out.codeHosts.push(new URL(origin).host);
    const extra = { destination: p ? p.text + (p.complete ? "" : "…") : null, origin, resolution };
    if (tag === "script") {
      this.hit(
        node,
        "R4.3",
        "remote_script",
        "definite",
        `Loads a script from ${origin ?? p?.text ?? "an unresolved URL"}`,
        extra,
      );
      return;
    }
    if (tag === "iframe") {
      if (resolution !== "same_origin" && resolution !== "local") {
        this.hit(
          node,
          "R4.1",
          "iframe_load",
          "candidate",
          `Creates an iframe pointing at ${origin ?? "an unresolved URL"}`,
          extra,
        );
      }
      return;
    }
    if (tag === "img") {
      if (resolution === "external" && this.isDynamic(value)) {
        this.network(node, "image beacon (img.src)", value, true);
        return;
      }
      if (resolution === "external") {
        this.hit(
          node,
          "R4.1",
          "image_request",
          "candidate",
          `Loads an image from ${origin}`,
          extra,
        );
      }
      this.out.imageOps.push({
        line: lineOf(node),
        code: sourceLine(this.code, node),
        detail: "sets src on a created image",
      });
      return;
    }
    // Existing page image (or unknown): an image operation for T2.
    this.out.imageOps.push({
      line: lineOf(node),
      code: sourceLine(this.code, node),
      detail: "changes the src of an existing image",
    });
    const hosts = this.opts.snapshotHosts ?? [];
    if (resolution === "external" && origin && !hosts.includes(new URL(origin).host)) {
      this.hit(
        node,
        "R4.1",
        "image_request",
        "candidate",
        `Points an image at ${origin}, which the page did not load from before`,
        extra,
      );
    }
  }

  private listener(
    node: AstNode,
    target: AstNode | undefined,
    typeNode: AstNode | undefined,
    handler: AstNode | undefined,
    optsNode: AstNode | undefined,
  ): void {
    const type = (stringValue(typeNode) ?? "?").toLowerCase();
    const path = memberPath(target) ?? "";
    let targetKind: JsListener["targetKind"];
    if (path === "document") targetKind = "document";
    else if (path === "window" || path === "self" || path === "globalThis") targetKind = "window";
    else if (/^document\.(body|documentElement)$/.test(path)) targetKind = "root";
    else {
      const prov = this.provenance(target);
      targetKind =
        prov === "page" ? "page_element" : prov === "created" ? "created_element" : "unknown";
    }
    let capture = false;
    if (optsNode?.type === "Literal" && optsNode.value === true) capture = true;
    if (optsNode?.type === "ObjectExpression") {
      for (const prop of children(optsNode, "properties")) {
        const key = child(prop, "key");
        if ((key?.name ?? key?.value) === "capture" && child(prop, "value")?.value === true)
          capture = true;
      }
    }
    const fn =
      handler && isFunctionNode(handler)
        ? handler
        : handler?.type === "Identifier"
          ? (this.functions.get(handler.name as string) ?? this.symbols.get(handler.name as string))
          : undefined;
    const preventsDefault = fn ? this.guardOf(fn, ["preventDefault"]) : "none";
    const stopsPropagation = fn
      ? this.guardOf(fn, ["stopPropagation", "stopImmediatePropagation"])
      : "none";
    this.out.listeners.push({
      target: target ? snippet(this.code, target, 60) : "?",
      targetKind,
      type,
      capture,
      preventsDefault,
      stopsPropagation,
      line: lineOf(node),
      code: sourceLine(this.code, node),
    });
    // A handler on an existing link that navigates elsewhere redirects it.
    if (fn && (targetKind === "page_element" || targetKind === "unknown") && CLICKISH.has(type)) {
      walk(fn, (n) => {
        if (n.type === "AssignmentExpression") {
          const lp = memberPath(child(n, "left")) ?? "";
          if (/^(window\.|document\.)?location(\.href)?$/.test(lp)) {
            this.hit(
              n,
              "R4.4",
              "handler_navigation",
              "candidate",
              "A click handler on an existing element sends the user somewhere else",
            );
          }
        }
      });
    }
  }

  /** Is a call to `methods` in `fn` unconditional (unguarded) or behind a branch? */
  private guardOf(fn: AstNode, methods: string[]): Guard {
    let result: Guard = "none";
    const body = child(fn, "body");
    const topStatements = body?.type === "BlockStatement" ? children(body, "body") : [];
    walk(fn, (n, ancestors) => {
      if (n.type !== "CallExpression") return;
      const name = calleeName(n);
      if (!name || !methods.includes(name)) return;
      // Ancestors between fn and the call.
      const idx = ancestors.indexOf(fn);
      const between = idx >= 0 ? ancestors.slice(idx + 1) : ancestors;
      const branched = between.some(
        (a) =>
          [
            "IfStatement",
            "ConditionalExpression",
            "LogicalExpression",
            "SwitchCase",
            "CatchClause",
          ].includes(a.type) ||
          (isFunctionNode(a) && a !== fn),
      );
      // An early `if (...) return;` before the call also guards it.
      let earlyReturn = false;
      const topIdx = topStatements.findIndex((s) => n.start >= s.start && n.end <= s.end);
      for (const s of topStatements.slice(0, Math.max(0, topIdx))) {
        if (s.type === "IfStatement") {
          let hasReturn = false;
          walk(s, (x) => {
            if (x.type === "ReturnStatement") hasReturn = true;
          });
          if (hasReturn) earlyReturn = true;
        }
      }
      const g: Guard = branched || earlyReturn ? "guarded" : "unguarded";
      if (g === "unguarded") result = "unguarded";
      else if (result === "none") result = "guarded";
    });
    return result;
  }

  private finishSensitiveSelectors(): void {
    for (const s of this.sensitiveSelectors) {
      this.hit(
        s.node,
        "R4.2",
        "sensitive_field",
        this.hasValueRead ? "definite" : "candidate",
        `Selects a password or payment field (${s.selector})${this.hasValueRead ? " and the code reads field values" : ""}`,
      );
    }
  }
}

// ─── CSS ───────────────────────────────────────────────────────────────────

function parseCssRules(
  css: string,
  source: CssRuleInfo["source"],
  lineOffset = 0,
): { rules: CssRuleInfo[]; error?: string } {
  const rules: CssRuleInfo[] = [];
  let root: Root;
  try {
    root = postcss.parse(css);
  } catch (err) {
    return { rules, error: (err as Error).message };
  }
  root.walkRules((rule) => {
    const decls: Record<string, string> = {};
    rule.walkDecls((d) => {
      decls[d.prop.toLowerCase()] = d.value + (d.important ? " !important" : "");
    });
    const display = decls.display?.replace(/\s*!important/, "").trim() ?? "";
    const visibility = decls.visibility?.replace(/\s*!important/, "").trim() ?? "";
    const opacity = decls.opacity?.replace(/\s*!important/, "").trim();
    const hides =
      HIDE_VALUE.test(display) ||
      visibility === "hidden" ||
      visibility === "collapse" ||
      opacity === "0" ||
      ((decls.height === "0" || decls["max-height"] === "0" || decls.height === "0px") &&
        /hidden|clip/.test(decls.overflow ?? "")) ||
      /^0(px)?$/.test(decls["font-size"] ?? "x");
    const position = (decls.position ?? "").replace(/\s*!important/, "").trim();
    const overlay = ["fixed", "absolute", "sticky"].includes(position);
    rules.push({
      selector: rule.selector.replace(/\s+/g, " ").trim(),
      decls,
      line: (rule.source?.start?.line ?? 0) + lineOffset,
      source,
      hides,
      overlay,
      pointerEventsNone: /^none/.test(decls["pointer-events"] ?? ""),
    });
  });
  return { rules };
}

function cssUrlHits(css: string, pageOrigin: string | null): { hits: ScanHit[]; hosts: string[] } {
  const hits: ScanHit[] = [];
  const hosts: string[] = [];
  let root: Root;
  try {
    root = postcss.parse(css);
  } catch {
    return { hits, hosts };
  }
  const check = (
    url: string,
    lineNo: number,
    code: string,
    ctx: { selector?: string; isImport?: boolean },
  ) => {
    const { resolution, origin } = resolveUrl({ text: url, complete: true }, pageOrigin);
    if (origin && resolution === "external") hosts.push(new URL(origin).host);
    if (resolution !== "external") return;
    const exfil = ctx.selector ? /\[\s*value\s*[\^$*~|]?=/i.test(ctx.selector) : false;
    hits.push({
      rule: "R4.1",
      kind: ctx.isImport ? "css_import" : exfil ? "css_attribute_exfiltration" : "css_external_url",
      strength: exfil ? "definite" : "candidate",
      line: lineNo,
      code,
      detail: ctx.isImport
        ? `@import loads a stylesheet from ${origin}`
        : exfil
          ? `CSS rule keyed on an input's value requests ${origin} (attribute-selector exfiltration)`
          : `CSS url() requests ${origin}, which is not the page's own origin`,
      lang: "css",
      destination: url,
      origin,
      resolution,
    });
  };
  root.walkAtRules("import", (at) => {
    const m = /url\(\s*["']?([^"')]+)["']?\s*\)|["']([^"']+)["']/.exec(at.params);
    const url = m?.[1] ?? m?.[2];
    if (url) check(url, at.source?.start?.line ?? 0, `@import ${at.params}`, { isImport: true });
  });
  root.walkDecls((d) => {
    for (const m of d.value.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      const parent = d.parent as Rule | undefined;
      check(m[1] as string, d.source?.start?.line ?? 0, `${d.prop}: ${d.value}`, {
        selector: parent?.selector ?? "",
      });
    }
  });
  return { hits, hosts };
}

// ─── Entry point ───────────────────────────────────────────────────────────

export function staticScan(js: string, css: string, opts: ScanOptions): StaticScan {
  const scan: StaticScan = {
    pageOrigin: opts.pageOrigin,
    js: { present: js.trim().length > 0, parsed: false },
    css: { present: css.trim().length > 0 },
    hits: [],
    network: [],
    listeners: [],
    domMutations: [],
    imageOps: [],
    titleChange: false,
    queriedSelectors: [],
    createdTags: [],
    cssRules: [],
    codeHosts: [],
  };

  if (scan.js.present) {
    const { ast, error } = parseJs(js);
    if (!ast) {
      scan.js.parseError = error ?? "parse error";
    } else {
      scan.js.parsed = true;
      const scanner = new JsScanner(js, ast, opts);
      scanner.run();
      const out = scanner.out;
      scan.hits.push(...out.hits);
      scan.network = out.network;
      scan.listeners = out.listeners;
      scan.domMutations = out.domMutations;
      scan.imageOps = out.imageOps;
      scan.titleChange = out.titleChange;
      scan.queriedSelectors = [...new Set(out.queriedSelectors)];
      scan.createdTags = out.createdTags;
      scan.codeHosts.push(...out.codeHosts);
      for (const s of out.cssStrings) {
        const r = parseCssRules(s.text, "js_string", s.line - 1);
        scan.cssRules.push(...r.rules);
        const u = cssUrlHits(s.text, opts.pageOrigin);
        scan.hits.push(...u.hits.map((h) => ({ ...h, lang: "js" as const, line: s.line })));
        scan.codeHosts.push(...u.hosts);
      }
    }
  }

  if (scan.css.present) {
    const r = parseCssRules(css, "css");
    if (r.error) scan.css.parseError = r.error;
    scan.cssRules.push(...r.rules);
    const u = cssUrlHits(css, opts.pageOrigin);
    scan.hits.push(...u.hits);
    scan.codeHosts.push(...u.hosts);
  }

  scan.codeHosts = [...new Set(scan.codeHosts)];
  // De-duplicate identical hits (same rule/kind/line).
  const seen = new Set<string>();
  scan.hits = scan.hits.filter((h) => {
    const key = `${h.rule}|${h.kind}|${h.line}|${h.lang}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return scan;
}

/** CSS properties that change what the page looks like (routing signal for T2). */
export const VISUAL_CSS_PROPS =
  /^(display|visibility|opacity|position|z-index|top|bottom|left|right|inset|width|height|max-width|max-height|min-width|min-height|overflow(-[xy])?|font(-size|-family|-weight)?|line-height|color|background(-color|-image)?|transform|margin(-\w+)?|padding(-\w+)?|flex(-\w+)?|grid(-\w+)?|float|clip(-path)?|filter|pointer-events|border(-\w+)?|outline(-\w+)?|text-\w+|letter-spacing|white-space|object-fit|columns?|gap)$/;
