import { describe, expect, it } from "vitest";
import { extractAllTags, extractTag, extractTagAttributes } from "./parser.js";

describe("extractTag", () => {
  it("extracts inner text of the first match", () => {
    expect(extractTag("<CSS>body { color: red; }</CSS>", "CSS")).toBe("body { color: red; }");
  });

  it("is non-greedy across multiple same-named tags", () => {
    const text = "<CSS>first</CSS><CSS>second</CSS>";
    expect(extractTag(text, "CSS")).toBe("first");
  });

  it("handles multi-line content", () => {
    const text = "<JS>\n  (function(){\n    return 1;\n  })();\n</JS>";
    expect(extractTag(text, "JS")).toContain("function");
  });

  it("returns empty string for missing tag in non-strict mode", () => {
    expect(extractTag("nope", "CSS")).toBe("");
  });

  it("returns null for missing tag in strict mode", () => {
    expect(extractTag("nope", "CSS", { strict: true })).toBeNull();
  });

  it("preserves an explicitly empty tag as empty string", () => {
    expect(extractTag("<CSS></CSS>", "CSS")).toBe("");
  });

  it("does not match across mismatched tag names", () => {
    expect(extractTag("<CSS>x</JS>", "CSS")).toBe("");
  });
});

describe("extractAllTags", () => {
  it("returns every match in document order", () => {
    const text = "<ISSUE>a</ISSUE><other/><ISSUE>b</ISSUE>";
    expect(extractAllTags(text, "ISSUE")).toEqual(["a", "b"]);
  });

  it("returns an empty array when no matches", () => {
    expect(extractAllTags("nothing here", "ISSUE")).toEqual([]);
  });

  it("preserves empty-content matches", () => {
    expect(extractAllTags("<ISSUE></ISSUE><ISSUE>x</ISSUE>", "ISSUE")).toEqual(["", "x"]);
  });
});

describe("extractTagAttributes", () => {
  it("parses attributes from a single opener", () => {
    const text = `<ISSUE severity="major" selector=".foo">…</ISSUE>`;
    expect(extractTagAttributes(text, "ISSUE")).toEqual([
      { severity: "major", selector: ".foo" },
    ]);
  });

  it("parses attributes from multiple openers independently", () => {
    const text =
      `<ISSUE severity="major" selector=".a">…</ISSUE>` +
      `<ISSUE severity="moderate" selector=".b">…</ISSUE>`;
    expect(extractTagAttributes(text, "ISSUE")).toEqual([
      { severity: "major", selector: ".a" },
      { severity: "moderate", selector: ".b" },
    ]);
  });

  it("returns an empty record for openers with no attributes", () => {
    expect(extractTagAttributes("<ISSUE>x</ISSUE>", "ISSUE")).toEqual([{}]);
  });

  it("returns an empty array when no openers exist", () => {
    expect(extractTagAttributes("nothing", "ISSUE")).toEqual([]);
  });
});
