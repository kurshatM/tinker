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
import { HashingEmbedder } from "../../src/precedents/hashing-embedder.js";
import { documentText } from "../../src/precedents/precedents.js";
import { startingDocument } from "../../src/precedents/starting.js";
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
  outcome: rules.length ? "violation" : "no_violation",
  tier: rules.length ? "T4" : null,
  rules,
  reason: `${caseId} reason`,
  caseSummary: `${caseId} summary`,
  request: `${caseId} request`,
  site: null,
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
describe("InMemoryPrecedentStore (no embedder: rule-overlap fallback)", () => {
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
 * With an embedder the store ranks by cosine similarity of the shared query and
 * document texts, exactly as the app's pgvector store does.
 */
describe("InMemoryPrecedentStore (embedding search)", () => {
  const ads = {
    ...precedent("case-201", ["R2.3"]),
    tier: "T2" as const,
    caseSummary:
      'Site news.example. Request: "hide the ads on this news page". It CSS hides 3 selector(s).',
  };
  const adsOtherRule = {
    ...precedent("case-203", ["R4.1"]),
    caseSummary:
      'Site news.example. Request: "hide the ads on this page". It CSS hides 2 selector(s).',
  };
  const wiki = {
    ...precedent("case-202", ["R2.3"]),
    tier: "T2" as const,
    caseSummary:
      'Site wikipedia.org. Request: "make this article dark mode". It CSS sets background, color.',
  };
  const q = (summary: string, ruleIds: string[] = ["R2.3"]) => ({
    site: null,
    ruleIds,
    request: "",
    caseSummary: summary,
  });
  const adsQuery = q(
    'Site news.example. Request: "hide the ads on this page". It CSS hides 2 selector(s).',
  );

  it("returns only decisions that considered a rule in question, even when another is more similar", async () => {
    const out = await new InMemoryPrecedentStore([adsOtherRule, wiki, ads], {
      embedder: new HashingEmbedder(256),
      minSimilarity: 0,
    }).search(adsQuery);
    // case-203 is the closest text but decided R4.1, not the R2.3 in question.
    expect(out.map((p) => p.caseId)).toEqual(["case-201", "case-202"]);
    expect(out[0]).toMatchObject({ decidedBy: "seed", verdict: "violation T2", rules: ["R2.3"] });
    expect(out[0]?.note).toMatch(/^Team \(starting set\) decided violation T2 \(R2.3\)/);
  });

  it("ranks by similarity within the filter and drops what falls under the floor", async () => {
    const all = await new InMemoryPrecedentStore([wiki, ads], {
      embedder: new HashingEmbedder(256),
      minSimilarity: 0,
    }).search(adsQuery);
    const cut = ((all[0]?.similarity ?? 0) + (all[1]?.similarity ?? 0)) / 2;
    const out = await new InMemoryPrecedentStore([wiki, ads], {
      embedder: new HashingEmbedder(256),
      minSimilarity: cut,
    }).search(adsQuery);
    expect(out.map((p) => p.caseId)).toEqual(["case-201"]);
  });

  it("a query with no rule in question finds no starting precedent, without an embedding call", async () => {
    const e = new HashingEmbedder(256);
    const out = await new InMemoryPrecedentStore([ads, wiki], {
      embedder: e,
      minSimilarity: 0,
    }).search(q("hide the ads", []));
    expect(out).toEqual([]);
    expect(e.calls).toBe(0);
  });

  it("uses precomputed embeddings from the same model, so a run embeds only its query", async () => {
    const e = new HashingEmbedder(256);
    const [v1, v2] = await e.embed(
      [documentText(startingDocument(ads)), documentText(startingDocument(wiki))],
      "document",
    );
    const pre = [
      { ...ads, embedding: v1, embeddingModel: e.model },
      { ...wiki, embedding: v2, embeddingModel: e.model },
    ];
    e.calls = 0;
    const store = new InMemoryPrecedentStore(pre, { embedder: e, minSimilarity: 0.3 });
    await store.search(q("hide the ads"));
    expect(e.calls).toBe(1);
    // A different model's vectors are never compared: they are embedded again.
    const other = new HashingEmbedder(256, "other-model");
    await new InMemoryPrecedentStore(pre, { embedder: other }).search(q("hide the ads"));
    expect(other.calls).toBe(2);
  });

  it("a failing embedder throws to the pipeline and the failure is kept for the run row", async () => {
    const broken = {
      model: "x",
      dimensions: 4,
      embed: async () => {
        throw new Error("Gemini embeddings HTTP 429: quota");
      },
    };
    const store = new InMemoryPrecedentStore([ads], { embedder: broken });
    await expect(store.search(q("anything"))).rejects.toThrow(/429/);
    expect(store.failures).toEqual(["Gemini embeddings HTTP 429: quota"]);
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

  /** An array whose entries miss required fields stops the script too. */
  it("throws when a precedent is malformed", () => {
    const file = join(tempDir(), "bad-entry.json");
    writeFileSync(file, '[{"caseId":"c1"}]');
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
