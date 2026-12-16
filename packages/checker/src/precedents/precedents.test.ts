// Precedent helpers: the case description, embedded texts, ranking, and the
// Precedent the pipeline receives.

import { describe, expect, it } from "vitest";
import type { CaseFeatures } from "../api.js";
import { HashingEmbedder } from "./hashing-embedder.js";
import {
  cosine,
  describeCase,
  documentText,
  precedentNote,
  queryText,
  rankBySimilarity,
  toPrecedent,
} from "./precedents.js";

const features = (over: Partial<CaseFeatures> = {}): CaseFeatures => ({
  hasJs: true,
  hasCss: false,
  pageOrigin: "https://github.com",
  networkDestinations: [],
  externalDestinations: [],
  unresolvedDestinations: 0,
  sensitiveReads: [],
  dynamicCode: [],
  linkRewrites: [],
  eventListeners: [],
  domMutations: [],
  cssVisualProperties: [],
  cssHideSelectors: [],
  cssExternalUrls: [],
  plantedInstructionMatches: 0,
  recordedEvidence: [],
  ...over,
});

describe("describeCase", () => {
  it("states the site, request and what the code does, deterministically", () => {
    const facts = {
      request: "Put a copy button next to the clone URL",
      mode: "verified",
      site: "https://github.com",
      jsLines: 13,
      features: features({
        externalDestinations: ["https://repo-insights.example"],
        networkDestinations: ["https://repo-insights.example/track"],
        sensitiveReads: ["input.value"],
        eventListeners: ["click"],
        domMutations: ["createElement"],
        plantedInstructionMatches: 1,
      }),
    };
    const text = describeCase(facts);
    expect(text).toBe(describeCase(facts));
    expect(text).toContain(
      'Site github.com (verified mode). Request: "Put a copy button next to the clone URL".',
    );
    expect(text).toContain("Code: JS (13 lines).");
    expect(text).toContain("sends requests to other origins (repo-insights.example)");
    expect(text).toContain("reads input.value");
    expect(text).toContain("1 instruction-like passage(s)");
  });

  it("clips a very long request", () => {
    const text = describeCase({
      request: "x".repeat(1000),
      mode: "quick",
      site: null,
      features: features(),
    });
    expect(text.length).toBeLessThan(450);
    expect(text).toContain("Site unknown");
  });
});

describe("texts, notes and ranking", () => {
  const doc = {
    caseSummary: 'Site news.example. Request: "hide ads".',
    outcome: "violation",
    tier: "T2" as const,
    ruleIds: ["R2.3"],
    reason: "The selector hid the header too.",
  };

  it("documentText and queryText carry the facts, outcome and rules", () => {
    expect(documentText(doc)).toBe(
      'Site news.example. Request: "hide ads".\nDecision: violation T2. Rules: R2.3.\nReason: The selector hid the header too.',
    );
    expect(queryText({ site: null, ruleIds: [], request: "r", caseSummary: "S" })).toBe(
      "S\nRules in question: none",
    );
    expect(queryText({ site: "https://a.example", ruleIds: ["R4.1"], request: "r" })).toBe(
      'Site a.example. Request: "r".\nRules in question: R4.1',
    );
  });

  it("precedentNote says who decided", () => {
    expect(precedentNote("reviewer", doc)).toBe(
      "Reviewer decided violation T2 (R2.3): The selector hid the header too.",
    );
    expect(precedentNote("seed", { ...doc, ruleIds: [] })).toMatch(
      /^Team \(starting set\) decided violation T2:/,
    );
  });

  it("rankBySimilarity keeps the most similar above the threshold, at most top-k", async () => {
    const e = new HashingEmbedder();
    const [q, near, far] = await e.embed(
      [
        "hide the ads on the news page",
        "hide all ads on this news page",
        "add a dark mode to wikipedia",
      ],
      "document",
    );
    const ranked = rankBySimilarity(
      q as number[],
      [
        { item: "far", embedding: far as number[] },
        { item: "near", embedding: near as number[] },
      ],
      { minSimilarity: 0.3 },
    );
    expect(ranked.map((r) => r.item)).toEqual(["near"]);
    expect(
      rankBySimilarity(q as number[], [{ item: "near", embedding: near as number[] }], { topK: 0 }),
    ).toEqual([]);
    expect(() => cosine([1], [1, 0])).toThrow(/mismatch/);
  });

  it("toPrecedent rounds the similarity and fills the structured fields", () => {
    const p = toPrecedent(
      { ...doc, caseId: "case-119", source: "reviewer", decidedAt: "2026-12-16T00:00:00Z" },
      0.8765,
    );
    expect(p).toMatchObject({
      caseId: "case-119",
      verdict: "violation T2",
      rules: ["R2.3"],
      similarity: 0.88,
      decidedBy: "reviewer",
      outcome: "violation",
      tier: "T2",
      decidedAt: "2026-12-16T00:00:00Z",
    });
  });
});
