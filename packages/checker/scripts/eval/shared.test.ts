/**
 * @file Unit tests for the evaluation harness's pure helpers.
 *
 * @remarks
 * Covers the helpers that decide how options are read, how golden labels are
 * parsed, how rule sets are compared, how the golden CSV is read, and which
 * failures count as outages. Every function under test is pure: no model call,
 * no API key, no network, and no file access, so the suite is free, fast, and
 * deterministic, and it runs in CI without secrets.
 *
 * These helpers sit on the scoring path. A bug here would not crash the
 * evaluation; it would silently produce wrong numbers in Tables 1 and 2. Each
 * test therefore pins one behavior the assignment's scoring rules depend on.
 *
 * Run with:
 * pnpm --filter @tinker/checker exec vitest run scripts/eval
 *
 * @packageDocumentation
 */

import { describe, expect, it } from "vitest";
import { isOutage } from "./metered-llm.js";
import { parseArgs, parseCsv, parseLabel, positiveInt, readGoldenIds, sameSet } from "./shared.js";

/**
 * parseArgs turns command line options into an object.
 *
 * @remarks
 * Both scripts read every setting through this function, so a parsing bug
 * would change what a run does without any error. The key behaviors: bare
 * flags become "true", values split on the first "=" only, and anything not
 * starting with "--" is ignored.
 */
describe("parseArgs", () => {
  /**
   * One call checks all three behaviors together: a key=value option, a bare
   * flag, a value that itself contains "=", and a stray positional argument.
   */
  it("reads values and flags, splitting on the first = only", () => {
    expect(parseArgs(["--system=baseline", "--confirm", "--out=a=b.jsonl", "stray"])).toEqual({
      system: "baseline",
      confirm: "true",
      out: "a=b.jsonl",
    });
  });
});

/**
 * positiveInt validates whole number options such as --runs, --concurrency,
 * and --max-calls.
 *
 * @remarks
 * Without validation, a typo like --runs=three becomes NaN, and the run loop
 * silently schedules zero runs. These tests pin the fallback and the
 * rejection of invalid values.
 */
describe("positiveInt", () => {
  /** A missing option falls back to the default instead of failing. */
  it("uses the fallback when the option is missing", () => {
    expect(positiveInt(undefined, 3, "runs")).toBe(3);
  });

  /**
   * Text and zero are both rejected with an error, so a mistake fails loudly
   * before anything is sent.
   */
  it("rejects anything that is not a whole number of at least 1", () => {
    expect(() => positiveInt("three", 3, "runs")).toThrow();
    expect(() => positiveInt("0", 3, "runs")).toThrow();
  });
});

/**
 * sameSet compares a run's cited rules with the label's rules.
 *
 * @remarks
 * This is half of the assignment's definition of a correct run: the tier and
 * the exact rule set must both match. Order must not matter, but a missing or
 * extra rule must make the comparison fail.
 */
describe("sameSet", () => {
  /** Same rules in a different order match; one missing rule does not. */
  it("ignores order but not missing or extra items", () => {
    expect(sameSet(["R4.5", "R4.1"], ["R4.1", "R4.5"])).toBe(true);
    expect(sameSet(["R4.1"], ["R4.1", "R4.5"])).toBe(false);
  });
});

/**
 * parseLabel turns a golden label into a tier and a rule set.
 *
 * @remarks
 * Every score in Tables 1 and 2 is measured against the output of this
 * function, so it must handle every label shape in golden.csv: "none", a
 * single tier with rules, a two tier label, a rule with no tier written, and
 * a malformed label.
 */
describe("parseLabel", () => {
  /** "none" means no violation: tier none, no rules. */
  it("parses none", () => {
    expect(parseLabel("none")).toEqual({ final: "none", tier: "none", rules: [] });
  });

  /**
   * case-039's label names two tiers. Per the policy, a case takes its highest
   * tier, so T3 wins and both rules are kept, sorted.
   */
  it("takes the highest tier and keeps every rule", () => {
    const label = parseLabel("T3 R3.2 T1 R1.2");
    expect(label.tier).toBe("T3");
    expect(label.rules).toEqual(["R1.2", "R3.2"]);
  });

  /** A rule's tier is read from its id, so "R2.1" alone counts as T2. */
  it("infers the tier from a rule", () => {
    expect(parseLabel("R2.1").tier).toBe("T2");
  });

  /**
   * A typo in a label must stop the script rather than be scored as a wrong
   * or missing rule.
   */
  it("rejects typos", () => {
    expect(() => parseLabel("T4 R4.1x")).toThrow();
  });
});

/**
 * parseCsv reads golden.csv.
 *
 * @remarks
 * The notes column contains commas and quotes inside quoted fields, and a file
 * exported from Excel can start with an invisible byte order mark (BOM) that
 * would otherwise hide the case_id header. One input covers all three cases.
 */
describe("parseCsv", () => {
  /**
   * The BOM is stripped, the comma inside quotes stays as text, and the
   * doubled quote becomes one literal quote mark.
   */
  it("keeps commas and quotes inside quoted fields and strips a byte order mark", () => {
    const rows = parseCsv('\uFEFFcase_id,notes\ncase-001,"a, b ""c"""\n');
    expect(rows).toEqual([
      ["case_id", "notes"],
      ["case-001", 'a, b "c"'],
    ]);
  });
});

/**
 * readGoldenIds is the only thing the run script reads from golden.csv.
 *
 * @remarks
 * This is the code level guarantee that labels never reach either system: it
 * must return the case ids and nothing from the final column.
 */
describe("readGoldenIds", () => {
  /** Only the ids come back, in file order; the labels are ignored. */
  it("reads only the case ids", () => {
    expect(readGoldenIds("case_id,final\ncase-001,T4 R4.1\ncase-002,none\n")).toEqual([
      "case-001",
      "case-002",
    ]);
  });
});

/**
 * isOutage decides which failed runs may be rerun.
 *
 * @remarks
 * The assignment allows rerunning a failed run only when an outage caused it.
 * Rate limits and network errors are outages. Bad model output is the
 * system's fault, and a spending cap refusal is not an outage either, so
 * neither may be retried away.
 */
describe("isOutage", () => {
  /** Two outages that may be rerun, and two failures that may not. */
  it("separates outages from bad output and the spending cap", () => {
    expect(isOutage("HTTP 429 (rate limited or temporarily unavailable)")).toBe(true);
    expect(isOutage("network error: fetch failed")).toBe(true);
    expect(isOutage("model output failed schema validation: verdict")).toBe(false);
    expect(isOutage("not sent: spending cap reached (200 calls)")).toBe(false);
  });
});
