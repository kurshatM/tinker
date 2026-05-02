import { describe, expect, it } from "vitest";
import { parseVerification } from "./verification.parser.js";

describe("parseVerification", () => {
  it("parses a success verdict", () => {
    const text = "<STATUS>success</STATUS><NOTES>Looks correct.</NOTES>";
    expect(parseVerification(text)).toEqual({
      status: "success",
      notes: "Looks correct.",
    });
  });

  it("normalizes status case + whitespace", () => {
    const text = "<STATUS>  SUCCESS  </STATUS><NOTES>ok</NOTES>";
    expect(parseVerification(text)).toMatchObject({ status: "success" });
  });

  it("parses a fix verdict with all four payload tags", () => {
    const text =
      "<STATUS>fix</STATUS>" +
      "<CSS>body { background: blue; }</CSS>" +
      "<JS>console.log('fix');</JS>" +
      "<REASONING>Original colors were unchanged.</REASONING>";
    expect(parseVerification(text)).toEqual({
      status: "fix",
      css: "body { background: blue; }",
      js: "console.log('fix');",
      reasoning: "Original colors were unchanged.",
    });
  });

  it("treats missing NOTES as empty string in success", () => {
    const text = "<STATUS>success</STATUS>";
    expect(parseVerification(text)).toEqual({ status: "success", notes: "" });
  });

  it("treats missing CSS/JS/REASONING as empty strings in fix", () => {
    const text = "<STATUS>fix</STATUS>";
    expect(parseVerification(text)).toEqual({
      status: "fix",
      css: "",
      js: "",
      reasoning: "",
    });
  });

  it("returns unknown-status error for any other value", () => {
    const text = "<STATUS>maybe</STATUS><NOTES>hmm</NOTES>";
    expect(parseVerification(text)).toMatchObject({
      kind: "parse-error",
      reason: "unknown-status",
    });
  });

  it("returns unknown-status error when STATUS tag is missing entirely", () => {
    expect(parseVerification("just text")).toMatchObject({
      kind: "parse-error",
      reason: "unknown-status",
    });
  });
});
