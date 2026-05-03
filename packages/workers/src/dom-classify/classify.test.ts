import { describe, expect, it } from "vitest";
import type { SerializedClassifyNode } from "../rpc/comlink-types.js";
import { MAX_TINT_DEPTH, classifyJson, classifyTree } from "./classify.js";

function node(
  tag: string,
  overrides: Partial<SerializedClassifyNode> = {},
): SerializedClassifyNode {
  return {
    tag,
    id: "",
    classes: [],
    directText: "",
    rect: { x: 0, y: 0, width: 100, height: 100 },
    selector: tag.toLowerCase(),
    children: [],
    ...overrides,
  };
}

describe("classifyTree", () => {
  it("emits one entry per node in document order", () => {
    const tree = node("DIV", {
      selector: "div",
      children: [
        node("SPAN", { selector: "div > span", directText: "a" }),
        node("SVG", { selector: "div > svg" }),
      ],
    });
    const out = classifyTree(tree);
    expect(out.map((c) => c.selector)).toEqual(["div", "div > span", "div > svg"]);
  });

  it("counts same-category text ancestors for nestingDepth", () => {
    const inner = node("STRONG", { selector: "p > span > strong", directText: "deep" });
    const middle = node("SPAN", {
      selector: "p > span",
      directText: "middle",
      children: [inner],
    });
    const tree = node("P", {
      selector: "p",
      directText: "outer",
      children: [middle],
    });
    const out = classifyTree(tree);
    expect(out.find((c) => c.selector === "p")?.nestingDepth).toBe(0);
    expect(out.find((c) => c.selector === "p > span")?.nestingDepth).toBe(1);
    expect(out.find((c) => c.selector === "p > span > strong")?.nestingDepth).toBe(2);
  });

  it("does not count neutral ancestors toward nestingDepth", () => {
    const inner = node("STRONG", { selector: "outer > wrap > strong", directText: "deep" });
    const middle = node("DIV", {
      selector: "outer > wrap",
      children: [inner],
    });
    const outer = node("P", {
      selector: "outer",
      directText: "outer",
      children: [middle],
    });
    const out = classifyTree(outer);
    expect(out.find((c) => c.selector === "outer > wrap > strong")?.nestingDepth).toBe(1);
  });

  it("caps nestingDepth at MAX_TINT_DEPTH", () => {
    let cur: SerializedClassifyNode = node("SPAN", {
      selector: "deepest",
      directText: "x",
    });
    for (let i = 0; i < 8; i++) {
      cur = node("SPAN", {
        selector: `wrap${i}`,
        directText: `level${i}`,
        children: [cur],
      });
    }
    const out = classifyTree(cur);
    expect(out.find((c) => c.selector === "deepest")?.nestingDepth).toBe(MAX_TINT_DEPTH);
  });

  it("returns nestingDepth 0 for neutral nodes", () => {
    const tree = node("P", {
      selector: "outer",
      directText: "outer",
      children: [node("DIV", { selector: "inner" })],
    });
    const out = classifyTree(tree);
    expect(out.find((c) => c.selector === "inner")?.nestingDepth).toBe(0);
  });
});

describe("classifyJson", () => {
  it("parses a JSON-encoded tree", () => {
    const tree = node("DIV", {
      selector: "div",
      children: [node("SPAN", { selector: "div > span", directText: "hi" })],
    });
    expect(classifyJson(JSON.stringify(tree))).toHaveLength(2);
  });

  it("returns [] for malformed JSON", () => {
    expect(classifyJson("{not json")).toEqual([]);
  });

  it("returns [] for an empty object", () => {
    expect(classifyJson("{}")).toEqual([]);
  });
});
