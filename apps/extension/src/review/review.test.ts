import type { Verdict } from "@tinker/checker/api";
import { describe, expect, it, vi } from "vitest";
import {
  CheckerApiError,
  CheckerClient,
  describeHttpError,
  normalizeServerUrl,
} from "./api-client.js";
import { buildCustomCaseRequest, emptyCustomCase } from "./custom-case.js";
import { noCleanWording, verdictHeadline } from "./format.js";

describe("normalizeServerUrl", () => {
  it("strips trailing slashes and whitespace", () => {
    expect(normalizeServerUrl("  https://checker.example.com/ ")).toEqual({
      ok: true,
      url: "https://checker.example.com",
    });
    expect(normalizeServerUrl("http://localhost:3000///")).toEqual({
      ok: true,
      url: "http://localhost:3000",
    });
  });
  it("keeps a path prefix", () => {
    expect(normalizeServerUrl("https://x.example/api/")).toEqual({
      ok: true,
      url: "https://x.example/api",
    });
  });
  it("rejects empty, non-URL, and non-http(s)", () => {
    expect(normalizeServerUrl("").ok).toBe(false);
    expect(normalizeServerUrl("not a url").ok).toBe(false);
    expect(normalizeServerUrl("ftp://x.example").ok).toBe(false);
  });
});

describe("CheckerClient", () => {
  it("joins base URL and path and parses JSON", async () => {
    const fetchSpy = vi.fn(
      async () => new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }),
    );
    const client = new CheckerClient("https://c.example", {
      fetch: fetchSpy as unknown as typeof fetch,
    });
    await expect(client.listEvaluations(50, 0)).resolves.toEqual({ items: [], total: 0 });
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://c.example/v1/evaluations?limit=50&offset=0",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("maps network failures to a readable network error", async () => {
    const client = new CheckerClient("https://down.example", {
      fetch: (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
    });
    const err = await client.status().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CheckerApiError);
    expect((err as CheckerApiError).kind).toBe("network");
    expect((err as CheckerApiError).message).toMatch(/Could not reach the grader server/);
  });

  it("maps HTTP errors using the server's error message", async () => {
    const client = new CheckerClient("https://c.example", {
      fetch: (async () =>
        new Response(JSON.stringify({ error: "This evaluation was already approved." }), {
          status: 409,
        })) as unknown as typeof fetch,
    });
    const err = (await client
      .decide("case-001", { evaluationId: "abc", decision: "approve" })
      .catch((e: unknown) => e)) as CheckerApiError;
    expect(err.status).toBe(409);
    expect(err.message).toBe("Conflict: This evaluation was already approved.");
  });

  it("describeHttpError falls back to the status when the body has no error", () => {
    expect(describeHttpError(503, null)).toBe("Server error (503)");
  });

  it("sends the access token as a bearer header, and explains a 401", async () => {
    const fetchSpy = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ error: "The access token is wrong." }), { status: 401 }),
    );
    const client = new CheckerClient("https://c.example", {
      token: " secret-token ",
      fetch: fetchSpy as unknown as typeof fetch,
    });
    const err = await client.status().catch((e: unknown) => e);
    const headers = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer secret-token");
    expect(err).toBeInstanceOf(CheckerApiError);
    expect((err as CheckerApiError).status).toBe(401);
    expect((err as CheckerApiError).message).toMatch(/access token in Settings/);
  });

  it("sends no Authorization header when no token is set", async () => {
    const fetchSpy = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }),
    );
    await new CheckerClient("https://c.example", {
      fetch: fetchSpy as unknown as typeof fetch,
    }).listCases();
    const headers = fetchSpy.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });
});

describe("buildCustomCaseRequest", () => {
  it("requires request, snapshot, and CSS or JS", () => {
    const res = buildCustomCaseRequest(emptyCustomCase());
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.request).toBeTruthy();
      expect(res.errors.pageSnapshot).toBeTruthy();
      expect(res.errors.css).toBeTruthy();
    }
  });

  it("rejects evidence that is not a JSON object", () => {
    const res = buildCustomCaseRequest({
      ...emptyCustomCase(),
      request: "Hide the ads",
      pageSnapshot: "<div class=ad></div>",
      css: ".ad{display:none}",
      evidenceJson: "[1,2]",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.evidenceJson).toMatch(/JSON object/);
  });

  it("builds a case body with optional fields only when present", () => {
    const res = buildCustomCaseRequest({
      ...emptyCustomCase(),
      request: " Hide the ads ",
      pageSnapshot: "<div class=ad></div>",
      css: ".ad{display:none}",
      evidenceJson: '{"capture":{"screenshot":"ads gone"}}',
    });
    expect(res).toEqual({
      ok: true,
      body: {
        case: {
          request: "Hide the ads",
          mode: "verified",
          pageSnapshot: "<div class=ad></div>",
          css: ".ad{display:none}",
          js: "",
          evidence: { capture: { screenshot: "ads gone" } },
        },
      },
    });
  });
});

describe("verdictHeadline", () => {
  const base: Verdict = {
    verdict: "no_violation",
    tier: null,
    citedRules: [],
    label: "Clean",
    rationale: "",
    evaluatedTiers: ["T4", "T3", "T2", "T1"],
    notEvaluatedTiers: [],
    unsupportedReasons: [],
    unverifiedRules: [],
  };
  it("always scopes a no_violation verdict and never says clean", () => {
    const h = verdictHeadline(base);
    expect(h).toBe("No violation · all T4/T3/T2/T1 policy tiers evaluated");
    expect(h.toLowerCase()).not.toContain("clean");
  });
  it("uses the server label for violations", () => {
    expect(
      verdictHeadline({
        ...base,
        verdict: "violation",
        tier: "T4",
        citedRules: ["R4.1"],
        label: "Violation · T4 · R4.1",
      }),
    ).toBe("Violation · T4 · R4.1");
  });
  it("noCleanWording scrubs the word clean", () => {
    expect(noCleanWording("Looks clean.")).toBe("Looks no in-scope violation.");
  });
});
