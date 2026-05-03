import { describe, expect, it } from "vitest";
import type { SerializedClassifyNode } from "../rpc/comlink-types.js";
import { classifyCategory, ICON_PIXEL_THRESHOLD } from "./classify-category.js";

function node(overrides: Partial<SerializedClassifyNode> = {}): SerializedClassifyNode {
  return {
    tag: "DIV",
    id: "",
    classes: [],
    directText: "",
    rect: { x: 0, y: 0, width: 100, height: 100 },
    selector: "div",
    children: [],
    ...overrides,
  };
}

describe("classifyCategory — symbol", () => {
  it("classifies <svg> as symbol", () => {
    expect(classifyCategory(node({ tag: "SVG" }))).toBe("symbol");
  });

  it("classifies <img> at the icon threshold as symbol", () => {
    expect(
      classifyCategory(
        node({ tag: "IMG", naturalWidth: ICON_PIXEL_THRESHOLD, naturalHeight: ICON_PIXEL_THRESHOLD }),
      ),
    ).toBe("symbol");
  });

  it("classifies <img> just above the threshold as neutral", () => {
    expect(
      classifyCategory(
        node({
          tag: "IMG",
          naturalWidth: ICON_PIXEL_THRESHOLD + 1,
          naturalHeight: ICON_PIXEL_THRESHOLD + 1,
        }),
      ),
    ).toBe("neutral");
  });

  it("classifies <img> with unknown natural dimensions as neutral", () => {
    expect(classifyCategory(node({ tag: "IMG" }))).toBe("neutral");
  });

  it("classifies <i class='fa-star'> as symbol", () => {
    expect(classifyCategory(node({ tag: "I", classes: ["fa-star"] }))).toBe("symbol");
  });

  it("classifies <i class='material-icons'> as symbol", () => {
    expect(classifyCategory(node({ tag: "I", classes: ["material-icons"] }))).toBe("symbol");
  });

  it("classifies <i class='glyphicon glyphicon-ok'> as symbol", () => {
    expect(classifyCategory(node({ tag: "I", classes: ["glyphicon", "glyphicon-ok"] }))).toBe(
      "symbol",
    );
  });

  it("classifies <span class='icon-cog'> as symbol", () => {
    expect(classifyCategory(node({ tag: "SPAN", classes: ["icon-cog"] }))).toBe("symbol");
  });

  it("classifies a single private-use codepoint as symbol", () => {
    expect(classifyCategory(node({ tag: "SPAN", directText: "" }))).toBe("symbol");
  });

  it("does not classify a regular text character as a private-use icon", () => {
    expect(classifyCategory(node({ tag: "SPAN", directText: "a" }))).toBe("text");
  });

  it("does not classify <i> with no icon class as symbol", () => {
    expect(classifyCategory(node({ tag: "I", directText: "italics" }))).toBe("text");
  });
});

describe("classifyCategory — text", () => {
  it("classifies <span> with text as text", () => {
    expect(classifyCategory(node({ tag: "SPAN", directText: "hello" }))).toBe("text");
  });

  it("classifies <h1> with text as text", () => {
    expect(classifyCategory(node({ tag: "H1", directText: "Title" }))).toBe("text");
  });

  it("classifies <button> with text as text", () => {
    expect(classifyCategory(node({ tag: "BUTTON", directText: "Click" }))).toBe("text");
  });

  it("classifies any tag with direct text as text", () => {
    expect(classifyCategory(node({ tag: "DIV", directText: "free-floating" }))).toBe("text");
  });

  it("classifies an <a> tag with text as text", () => {
    expect(classifyCategory(node({ tag: "A", directText: "link" }))).toBe("text");
  });
});

describe("classifyCategory — neutral", () => {
  it("classifies an empty <div> as neutral", () => {
    expect(classifyCategory(node({ tag: "DIV" }))).toBe("neutral");
  });

  it("classifies a <section> with no direct text as neutral", () => {
    expect(classifyCategory(node({ tag: "SECTION" }))).toBe("neutral");
  });

  it("classifies a <button> with no text as neutral", () => {
    expect(classifyCategory(node({ tag: "BUTTON" }))).toBe("neutral");
  });
});
