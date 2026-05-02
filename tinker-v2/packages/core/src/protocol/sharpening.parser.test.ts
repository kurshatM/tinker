import { describe, expect, it } from "vitest";
import { parseSharpening } from "./sharpening.parser.js";

describe("parseSharpening", () => {
  it("returns empty issues for the empty <ISSUES></ISSUES> response", () => {
    expect(parseSharpening("<ISSUES></ISSUES>")).toEqual({ issues: [] });
  });

  it("parses a single moderate issue", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE severity="moderate" selector=".btn">` +
      "<FIX>padding: 8px;</FIX>" +
      "<REASON>Tight clickable area.</REASON>" +
      "</ISSUE>" +
      "</ISSUES>";
    expect(parseSharpening(text)).toEqual({
      issues: [
        {
          severity: "moderate",
          selector: ".btn",
          fix: "padding: 8px;",
          reason: "Tight clickable area.",
        },
      ],
    });
  });

  it("parses multiple issues in document order", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE severity="major" selector=".a"><FIX>a-fix</FIX><REASON>a</REASON></ISSUE>` +
      `<ISSUE severity="moderate" selector=".b"><FIX>b-fix</FIX><REASON>b</REASON></ISSUE>` +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues.map((i) => i.selector)).toEqual([".a", ".b"]);
    expect(result.issues.map((i) => i.severity)).toEqual(["major", "moderate"]);
  });

  it("trims whitespace inside FIX and REASON", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE severity="major" selector=".x">` +
      "<FIX>  padding: 4px;\n  </FIX>" +
      "<REASON>\n  spacing\n</REASON>" +
      "</ISSUE>" +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues[0]).toMatchObject({ fix: "padding: 4px;", reason: "spacing" });
  });

  it("accepts attribute order swapped (selector before severity)", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE selector=".x" severity="major"><FIX>f</FIX><REASON>r</REASON></ISSUE>` +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues).toHaveLength(1);
  });

  it("preserves minor issues if the model returns them anyway", () => {
    // The prompt says "Skip minor", but if the model leaks one through we should
    // surface it; downstream is the right place to filter by severity.
    const text =
      "<ISSUES>" +
      `<ISSUE severity="minor" selector=".x"><FIX>f</FIX><REASON>r</REASON></ISSUE>` +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues[0]?.severity).toBe("minor");
  });

  it("skips a malformed ISSUE block (missing FIX) instead of failing the batch", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE severity="major" selector=".bad"><REASON>r</REASON></ISSUE>` +
      `<ISSUE severity="moderate" selector=".good"><FIX>f</FIX><REASON>r</REASON></ISSUE>` +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues.map((i) => i.selector)).toEqual([".good"]);
  });

  it("skips an ISSUE with an unknown severity", () => {
    const text =
      "<ISSUES>" +
      `<ISSUE severity="cosmic" selector=".x"><FIX>f</FIX><REASON>r</REASON></ISSUE>` +
      "</ISSUES>";
    const result = parseSharpening(text);
    if ("kind" in result) throw new Error("unexpected error");
    expect(result.issues).toEqual([]);
  });

  it("returns empty issues when outer ISSUES wrapper is missing", () => {
    expect(parseSharpening("plain text")).toEqual({ issues: [] });
  });
});
