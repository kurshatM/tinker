import { describe, expect, it } from "vitest";
import { parseGeneration } from "./generation.parser.js";

describe("parseGeneration", () => {
  it("extracts CSS and JS payloads", () => {
    const text = "<CSS>body { color: red; }</CSS>\n<JS>console.log(1);</JS>";
    const result = parseGeneration(text);
    expect(result).toEqual({ css: "body { color: red; }", js: "console.log(1);" });
  });

  it("allows CSS-only response (empty JS tag)", () => {
    const text = "<CSS>body { color: red; }</CSS><JS></JS>";
    expect(parseGeneration(text)).toEqual({ css: "body { color: red; }", js: "" });
  });

  it("allows JS-only response (empty CSS tag)", () => {
    const text = "<CSS></CSS><JS>console.log(1);</JS>";
    expect(parseGeneration(text)).toEqual({ css: "", js: "console.log(1);" });
  });

  it("allows missing CSS tag (treated as empty)", () => {
    const text = "<JS>console.log(1);</JS>";
    expect(parseGeneration(text)).toEqual({ css: "", js: "console.log(1);" });
  });

  it("returns empty-payload error when both tags are empty", () => {
    const text = "<CSS></CSS><JS></JS>";
    expect(parseGeneration(text)).toEqual({
      kind: "parse-error",
      reason: "empty-payload",
      raw: text,
    });
  });

  it("returns empty-payload error when both tags are whitespace", () => {
    const text = "<CSS>  \n  </CSS><JS>\t</JS>";
    const result = parseGeneration(text);
    if ("kind" in result) {
      expect(result.kind).toBe("parse-error");
      expect(result.reason).toBe("empty-payload");
    } else {
      throw new Error("expected parse error");
    }
  });

  it("returns empty-payload error when no tags exist at all", () => {
    expect(parseGeneration("hello, this is just prose")).toMatchObject({
      kind: "parse-error",
      reason: "empty-payload",
    });
  });

  it("preserves multi-line code with embedded quotes (the v1-JSON failure case)", () => {
    const js = `(function(){\n  const s = "hello \\"there\\"";\n  console.log(s);\n})();`;
    const text = `<CSS></CSS><JS>${js}</JS>`;
    const result = parseGeneration(text);
    if ("kind" in result) throw new Error("unexpected parse error");
    expect(result.js).toBe(js);
  });
});
