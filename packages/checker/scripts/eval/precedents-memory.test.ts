/**
 * @file Unit tests for the evaluation's in-memory precedent store.
 *
 * @remarks
 * The assignment requires every run to start from the same past decisions, with
 * no run affecting another. These tests pin the behaviors that guarantee it:
 * the store copies its input, ranks results predictably, and loads its starting
 * file safely. The file loader tests use a temporary folder, so nothing in the
 * repo is read or written. No API key or network is needed.
 *
 * @packageDocumentation
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  InMemoryPrecedentStore,
  type StartingPrecedent,
  loadStartingPrecedents,
} from "./precedents-memory.js";

/**
 * Builds a starting precedent for a test.
 *
 * @param caseId - The precedent's case id.
 * @param rules - The rules it cited.
 * @returns A precedent with a fixed verdict and note.
 */
const precedent = (caseId: string, rules: string[]): StartingPrecedent => ({
  caseId,
  verdict: "violation",
  rules,
  note: `${caseId} note`,
});

/**
 * Builds a search query for the given rules.
 *
 * @param ruleIds - The rules the checker is asking about.
 * @returns A query with no site and a fixed request.
 */
const query = (ruleIds: string[]) => ({ site: null, ruleIds, request: "test request" });

/**
 * InMemoryPrecedentStore gives each run its own copy of the starting precedents.
 *
 * @remarks
 * Search is a placeholder ranking: the share of the wanted rules a precedent
 * also cites. These tests pin that ranking, the cap of five, and the copy that
 * keeps runs independent.
 */
describe("InMemoryPrecedentStore", () => {
  /** It reports a working store, so the pipeline does not label it a stub. */
  it("reports itself as live", () => {
    expect(new InMemoryPrecedentStore([]).kind).toBe("live");
  });

  /** A full match scores 1 and ranks above a half match. */
  it("ranks by the share of wanted rules a precedent cites, best first", async () => {
    const store = new InMemoryPrecedentStore([
      precedent("c1", ["R4.1"]),
      precedent("c2", ["R4.1", "R4.5"]),
    ]);
    const results = await store.search(query(["R4.1", "R4.5"]));
    expect(results.map((r) => r.caseId)).toEqual(["c2", "c1"]);
    expect(results.map((r) => r.similarity)).toEqual([1, 0.5]);
  });

  /** A precedent sharing no rule is left out entirely. */
  it("drops precedents that share no rule", async () => {
    const store = new InMemoryPrecedentStore([precedent("c1", ["R2.3"])]);
    expect(await store.search(query(["R4.1"]))).toEqual([]);
  });

  /** At most five precedents are returned, so prompts stay small. */
  it("returns at most five results", async () => {
    const many = Array.from({ length: 7 }, (_, i) => precedent(`c${i}`, ["R4.1"]));
    const store = new InMemoryPrecedentStore(many);
    expect(await store.search(query(["R4.1"]))).toHaveLength(5);
  });

  /** A query with no rules matches nothing, and never divides by zero. */
  it("returns nothing for a query with no rules", async () => {
    const store = new InMemoryPrecedentStore([precedent("c1", ["R4.1"])]);
    expect(await store.search(query([]))).toEqual([]);
  });

  /**
   * Changing the shared starting list after a store is built must not change
   * that store. This is what keeps one run from affecting the next.
   */
  it("copies its input, so later changes to the starting list do not leak in", async () => {
    const original = precedent("c1", ["R4.1"]);
    const store = new InMemoryPrecedentStore([original]);
    original.rules.length = 0;
    original.rules.push("R2.3");
    const results = await store.search(query(["R4.1"]));
    expect(results.map((r) => r.caseId)).toEqual(["c1"]);
  });
});

/**
 * loadStartingPrecedents reads starting-precedents.json before any run.
 *
 * @remarks
 * A missing file is a valid empty setup. A malformed file is a setup mistake
 * that must stop the script before any money is spent.
 */
describe("loadStartingPrecedents", () => {
  /** Creates an empty temporary folder for one test. */
  const tempDir = () => mkdtempSync(join(tmpdir(), "precedents-"));

  /** A missing file means no starting precedents. */
  it("returns an empty list when the file does not exist", () => {
    expect(loadStartingPrecedents(join(tempDir(), "missing.json"))).toEqual([]);
  });

  /** A file that is not a JSON array stops the script. */
  it("throws when the file does not hold an array", () => {
    const file = join(tempDir(), "bad.json");
    writeFileSync(file, '{"caseId":"c1"}');
    expect(() => loadStartingPrecedents(file)).toThrow();
  });

  /** A valid file loads every precedent as written. */
  it("loads a valid list of precedents", () => {
    const file = join(tempDir(), "ok.json");
    const list = [precedent("c1", ["R4.1"])];
    writeFileSync(file, JSON.stringify(list));
    expect(loadStartingPrecedents(file)).toEqual(list);
  });
});
