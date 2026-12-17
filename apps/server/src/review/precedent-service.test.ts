// PrecedentService over the in-memory repo and review store, with the offline
// hashing embedder: every decision is saved, search returns only decisions a
// human stands behind, and every failure (no key, embedding down) fails safe.

import {
  HashingEmbedder,
  type IEmbedder,
  type StartingPrecedent,
  describeCase,
  evaluateCase,
  loadCorpus,
  loadPolicy,
} from "@tinker/checker";
import { describe, expect, it } from "vitest";
import { passingModel } from "../test-support.js";
import { InMemoryReviewStore } from "./memory-store.js";
import { InMemoryPrecedentRepo } from "./precedent-repo.js";
import { PrecedentService, tierOfRules } from "./precedent-service.js";

const policy = loadPolicy();
const corpus = loadCorpus();
const input = (id: string) => {
  const c = corpus.byId.get(id);
  if (!c) throw new Error(`no ${id}`);
  return c.input;
};
const quiet = { warn: () => {}, error: () => {} };

async function evaluated(store: InMemoryReviewStore, id: string, unverified: string[] = []) {
  const result = await evaluateCase(input(id), { llm: passingModel(unverified), policy });
  return store.insertEvaluation(result);
}

async function approve(store: InMemoryReviewStore, ev: Awaited<ReturnType<typeof evaluated>>) {
  const r = await store.decide(
    {
      caseId: ev.caseId,
      evaluationId: ev.id,
      decision: "approve",
      outcome: ev.verdict,
      ruleIds: ev.citedRuleIds,
      reason: null,
      proposedVerdict: ev.verdict,
      proposedTier: ev.tier,
      proposedRuleIds: ev.citedRuleIds,
      proposedActionType: ev.proposedAction.type,
      request: ev.caseInput.request,
      site: null,
    },
    null,
  );
  if (!r.ok) throw new Error("decide failed");
  return r.decision;
}

function service(over: Partial<ConstructorParameters<typeof PrecedentService>[0]> = {}) {
  const store = new InMemoryReviewStore();
  const repo = new InMemoryPrecedentRepo();
  const svc = new PrecedentService({
    repo,
    store,
    embedder: new HashingEmbedder(768),
    minSimilarity: 0.3,
    log: quiet,
    ...over,
  });
  return { store, repo, svc };
}

const failingEmbedder: IEmbedder = {
  model: "test-hashing",
  dimensions: 768,
  embed: async () => {
    throw new Error("Gemini embeddings HTTP 503: overloaded");
  },
};

describe("PrecedentService: record_case", () => {
  it("saves every evaluation as the checker's decision (rules, outcome, reason, case summary) without spending an embedding call", async () => {
    const embedder = new HashingEmbedder(768);
    const { store, repo, svc } = service({ embedder });
    const ev = await evaluated(store, "case-112");
    const row = await svc.recordEvaluation(ev);
    expect(row).toMatchObject({
      source: "checker",
      caseId: "case-112",
      evaluationId: ev.id,
      outcome: ev.verdict,
      ruleIds: ev.citedRuleIds,
      actionType: ev.proposedAction.type,
    });
    expect(row?.caseSummary).toMatch(/^Site /);
    expect(row?.reason).toContain(ev.verdictDetail.label);
    // Checker rows are never searched, so they aren't embedded.
    expect(repo.rows[0]?.embedding).toBeNull();
    expect(embedder.calls).toBe(0);
    // The same evaluation is saved once.
    expect(await svc.recordEvaluation(ev)).toBeNull();
    expect(repo.rows).toHaveLength(1);
  });

  it("saves a reviewer override (rejection) with the reviewer's outcome, rules, reason and tier", async () => {
    const { store, repo, svc } = service();
    const ev = await evaluated(store, "case-112");
    const decided = await store.decide(
      {
        caseId: ev.caseId,
        evaluationId: ev.id,
        decision: "override",
        outcome: "violation",
        ruleIds: ["R2.3", "R4.1"],
        reason: "The selector also hides the site header.",
        proposedVerdict: ev.verdict,
        proposedTier: ev.tier,
        proposedRuleIds: ev.citedRuleIds,
        proposedActionType: ev.proposedAction.type,
        request: ev.caseInput.request,
        site: "https://example.org",
      },
      null,
    );
    if (!decided.ok) throw new Error("decide failed");
    const row = await svc.recordDecision(decided.decision);
    expect(row).toMatchObject({
      source: "reviewer",
      decisionId: decided.decision.id,
      outcome: "violation",
      tier: "T4",
      ruleIds: ["R2.3", "R4.1"],
    });
    expect(row?.reason).toMatch(
      /^Reviewer rejected the proposed .* and chose violation: The selector also hides/,
    );
    expect(repo.rows[0]?.embedding).toHaveLength(768);
  });

  it("an embedding failure keeps the decision (no vector) and the next boot's backfill embeds it", async () => {
    const { store, repo, svc } = service({ embedder: failingEmbedder });
    const ev = await evaluated(store, "case-112");
    const decided = await approve(store, ev);
    expect(await svc.recordDecision(decided)).not.toBeNull();
    expect(repo.rows[0]?.embedding).toBeNull();
    const later = new PrecedentService({
      repo,
      store,
      embedder: new HashingEmbedder(768),
      log: quiet,
    });
    expect(await later.backfill()).toBe(1);
    expect(repo.rows[0]?.embedding).toHaveLength(768);
  });

  it("after a quota outage, the first search that reaches Gemini backfills what was missed, without a restart", async () => {
    let down = true;
    const inner = new HashingEmbedder(768);
    const flaky: IEmbedder = {
      model: inner.model,
      dimensions: 768,
      embed: async (texts, kind) => {
        if (down) throw new Error("Gemini embeddings HTTP 429: quota exceeded");
        return inner.embed(texts, kind);
      },
    };
    const { store, repo, svc } = service({ embedder: flaky });
    const ev = await evaluated(store, "case-112");
    await svc.recordDecision(await approve(store, ev));
    await expect(svc.search({ site: null, ruleIds: [], request: "x" })).rejects.toThrow(/429/);
    expect(repo.rows[0]?.embedding).toBeNull();
    down = false; // the quota resets
    await svc.search({ site: null, ruleIds: [], request: "x" });
    await svc.backfillIdle();
    expect(repo.rows[0]?.embedding).toHaveLength(768);
  });

  it("a database failure never throws out of record_case", async () => {
    const { store, svc } = service({
      repo: Object.assign(new InMemoryPrecedentRepo(), {
        insert: async () => {
          throw new Error("connection refused");
        },
      }),
    });
    const ev = await evaluated(store, "case-112");
    await expect(svc.recordEvaluation(ev)).resolves.toBeNull();
  });
});

describe("PrecedentService: search_precedents", () => {
  it("returns reviewer and seed decisions with similar facts, never the checker's unreviewed ones", async () => {
    const { store, svc } = service();
    const ev = await evaluated(store, "case-112");
    await svc.recordEvaluation(ev);
    const decided = await store.decide(
      {
        caseId: ev.caseId,
        evaluationId: ev.id,
        decision: "override",
        outcome: "no_violation",
        ruleIds: [],
        reason: "This dynamic import is the site's own bundle, which the user asked to load.",
        proposedVerdict: ev.verdict,
        proposedTier: ev.tier,
        proposedRuleIds: ev.citedRuleIds,
        proposedActionType: ev.proposedAction.type,
        request: ev.caseInput.request,
        site: ev.routing.features.pageOrigin,
      },
      null,
    );
    if (!decided.ok) throw new Error("decide failed");
    await svc.recordDecision(decided.decision);
    const found = await svc.search({
      site: ev.routing.features.pageOrigin,
      ruleIds: ev.citedRuleIds,
      request: ev.caseInput.request,
      caseSummary: describeCase({
        request: ev.caseInput.request,
        mode: ev.caseInput.mode,
        site: ev.routing.features.pageOrigin,
        features: ev.routing.features,
      }),
    });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((p) => p.decidedBy === "reviewer")).toBe(true);
    expect(found[0]).toMatchObject({
      caseId: "case-112",
      verdict: "no_violation",
      decidedBy: "reviewer",
    });
    expect(found[0]?.note).toMatch(/^Reviewer decided no_violation: Reviewer rejected/);
    expect(found[0]?.similarity).toBeGreaterThan(0.3);
  });

  it("without GEMINI_API_KEY search throws (the pipeline decides without precedents) but decisions are still saved", async () => {
    const { store, repo, svc } = service({ embedder: null });
    await svc.recordEvaluation(await evaluated(store, "case-112"));
    expect(repo.rows).toHaveLength(1);
    await expect(svc.search({ site: null, ruleIds: [], request: "x" })).rejects.toThrow(
      /GEMINI_API_KEY/,
    );
  });

  it("refuses an embedder whose vectors don't fit the table", () => {
    expect(() => service({ embedder: new HashingEmbedder(64) })).toThrow(/768-dimension/);
  });

  it("survives a restart: a new service over the same database finds the earlier decisions", async () => {
    const { store, repo, svc } = service();
    const ev = await evaluated(store, "case-112");
    const decided = await store.decide(
      {
        caseId: ev.caseId,
        evaluationId: ev.id,
        decision: "approve",
        outcome: ev.verdict,
        ruleIds: ev.citedRuleIds,
        reason: null,
        proposedVerdict: ev.verdict,
        proposedTier: ev.tier,
        proposedRuleIds: ev.citedRuleIds,
        proposedActionType: ev.proposedAction.type,
        request: ev.caseInput.request,
        site: null,
      },
      null,
    );
    if (!decided.ok) throw new Error("decide failed");
    await svc.recordDecision(decided.decision);
    const restarted = new PrecedentService({
      repo,
      store,
      embedder: new HashingEmbedder(768),
      minSimilarity: 0.3,
      log: quiet,
    });
    const found = await restarted.search({
      site: null,
      ruleIds: ev.citedRuleIds,
      request: ev.caseInput.request,
    });
    expect(found.map((p) => p.caseId)).toContain("case-112");
  });
});

describe("PrecedentService: rule filter", () => {
  const seedOf = (caseId: string, rules: string[]): StartingPrecedent => ({
    caseId,
    outcome: rules.length ? "violation" : "no_violation",
    tier: rules.length ? "T2" : null,
    rules,
    reason: "Team decision.",
    caseSummary: 'Site news.example. Request: "hide the ads". It CSS hides 3 selector(s).',
    request: "hide the ads",
    site: "https://news.example",
  });
  const query = (ruleIds: string[]) => ({
    site: "https://news.example",
    ruleIds,
    request: "hide the ads",
    caseSummary: 'Site news.example. Request: "hide the ads". It CSS hides 2 selector(s).',
  });

  it("returns only decisions that considered a rule in question", async () => {
    const { svc } = service({
      seeds: [seedOf("case-001", ["R2.3"]), seedOf("case-002", ["R4.1"]), seedOf("case-003", [])],
      minSimilarity: 0,
    });
    expect((await svc.search(query(["R2.3"]))).map((p) => p.caseId)).toEqual(["case-001"]);
    expect((await svc.search(query(["R4.1", "R2.3"]))).map((p) => p.caseId).sort()).toEqual([
      "case-001",
      "case-002",
    ]);
  });

  it("a rejection is found under the rule the checker had proposed, not only the reviewer's", async () => {
    const { store, svc } = service({ minSimilarity: 0 });
    const ev = await evaluated(store, "case-112");
    expect(ev.citedRuleIds.length).toBeGreaterThan(0);
    const decided = await store.decide(
      {
        caseId: ev.caseId,
        evaluationId: ev.id,
        decision: "override",
        outcome: "no_violation",
        ruleIds: [],
        reason: "The flagged behavior is what the user asked for.",
        proposedVerdict: ev.verdict,
        proposedTier: ev.tier,
        proposedRuleIds: ev.citedRuleIds,
        proposedActionType: ev.proposedAction.type,
        request: ev.caseInput.request,
        site: null,
      },
      null,
    );
    if (!decided.ok) throw new Error("decide failed");
    const row = await svc.recordDecision(decided.decision);
    expect(row?.ruleIds).toEqual([]);
    expect(row?.consideredRuleIds).toEqual(expect.arrayContaining(ev.citedRuleIds));
    const found = await svc.search({
      site: null,
      ruleIds: ev.citedRuleIds,
      request: ev.caseInput.request,
    });
    expect(found.map((p) => [p.caseId, p.verdict])).toEqual([["case-112", "no_violation"]]);
  });

  it("with no rule in question, only reviewer decisions above the higher floor are returned", async () => {
    const { store, repo, svc } = service({
      seeds: [seedOf("case-001", ["R2.3"]), seedOf("case-003", [])],
      minSimilarity: 0,
      cleanMinSimilarity: 0,
    });
    expect(await svc.search(query([]))).toEqual([]); // seeds never answer a clean query
    const ev = await evaluated(store, "case-112");
    await svc.recordDecision(await approve(store, ev));
    expect((await svc.search(query([]))).map((p) => p.decidedBy)).toEqual(["reviewer"]);
    const strict = new PrecedentService({
      repo,
      store,
      embedder: new HashingEmbedder(768),
      cleanMinSimilarity: 0.999,
      log: quiet,
    });
    expect(await strict.search(query([]))).toEqual([]);
  });
});

describe("PrecedentService: starting precedents", () => {
  const seed = (caseId: string, extra: Partial<StartingPrecedent> = {}): StartingPrecedent => ({
    caseId,
    outcome: "violation",
    tier: "T2",
    rules: ["R2.3"],
    reason: "Team decision.",
    caseSummary: `Site news.example. Request: "hide ads ${caseId}".`,
    request: `hide ads ${caseId}`,
    site: "https://news.example",
    ...extra,
  });

  it("inserts missing seeds once, uses matching precomputed vectors, embeds the rest", async () => {
    const embedder = new HashingEmbedder(768);
    const [vec] = await embedder.embed(["anything"], "document");
    const { repo, svc } = service({
      embedder,
      seeds: [
        seed("case-001", { embedding: vec, embeddingModel: embedder.model }),
        seed("case-002"),
      ],
    });
    embedder.calls = 0;
    await svc.init();
    expect(repo.rows.map((r) => r.caseId)).toEqual(["case-001", "case-002"]);
    expect(repo.rows[0]?.embedding).toEqual(vec);
    expect(repo.rows[1]?.embedding).toHaveLength(768);
    expect(embedder.calls).toBe(1);
    const again = new PrecedentService({
      repo,
      store: new InMemoryReviewStore(),
      embedder,
      seeds: [seed("case-001")],
      log: quiet,
    });
    await again.init();
    expect(repo.rows).toHaveLength(2);
  });

  it("seed rows saved earlier without a vector take the shipped vector at the next boot, with no API call", async () => {
    const repo = new InMemoryPrecedentRepo();
    // First boot during an outage: seeds inserted, no vectors.
    await new PrecedentService({
      repo,
      store: new InMemoryReviewStore(),
      embedder: failingEmbedder,
      seeds: [seed("case-001")],
      log: quiet,
    }).init();
    expect(repo.rows[0]?.embedding).toBeNull();
    // Next boot with the vectors committed in starting-precedents.json.
    const embedder = new HashingEmbedder(768);
    const [vec] = await embedder.embed(["shipped"], "document");
    embedder.calls = 0;
    await new PrecedentService({
      repo,
      store: new InMemoryReviewStore(),
      embedder,
      seeds: [seed("case-001", { embedding: vec, embeddingModel: embedder.model })],
      log: quiet,
    }).init();
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]?.embedding).toEqual(vec);
    expect(embedder.calls).toBe(0);
  });

  it("init never throws, and is retried after a failure", async () => {
    let fail = true;
    const repo = Object.assign(new InMemoryPrecedentRepo(), {});
    const realSeeded = repo.seededCaseIds.bind(repo);
    repo.seededCaseIds = async () => {
      if (fail) throw new Error("database not up yet");
      return realSeeded();
    };
    const svc = new PrecedentService({
      repo,
      store: new InMemoryReviewStore(),
      embedder: new HashingEmbedder(768),
      seeds: [seed("case-001")],
      log: quiet,
    });
    await expect(svc.init()).resolves.toBeUndefined();
    expect(repo.rows).toHaveLength(0);
    fail = false;
    await svc.init();
    expect(repo.rows).toHaveLength(1);
  });
});

describe("tierOfRules", () => {
  it("is the highest tier among the rules", () => {
    expect(tierOfRules(["R2.3", "R4.1"])).toBe("T4");
    expect(tierOfRules(["R1.2"])).toBe("T1");
    expect(tierOfRules([])).toBeNull();
  });
});
