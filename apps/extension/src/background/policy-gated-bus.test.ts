import { describe, expect, it, vi } from "vitest";
import {
  ContentActions,
  JobStep,
  ModelId,
  createJob,
  type IJobStore,
  type IMessageBus,
  type Job,
  type ModRecord,
} from "@tinker/core";
import { PolicyGatedMessageBus } from "./policy-gated-bus.js";

function makeJob(): Job {
  const job = createJob(
    {
      tabId: 7,
      prompt: "make headings blue",
      scope: "page",
      url: "https://example.test/article",
      hostname: "example.test",
      storageKey: "key",
      existingPrompts: [],
      modelOverride: "auto",
      modeOverride: "verified",
    },
    { now: () => 1 },
  );
  job.model = ModelId.Sonnet;
  return job;
}

function makeBus(pageHtml = "<html><body></body></html>") {
  const liveSnapshot = {
    snapshot: "{}",
    pageUrl: "https://example.test/article",
    pageHtml,
    pageHtmlTruncated: false,
  };
  const inner = {
    sendToBackground: vi.fn(),
    sendToTab: vi.fn(async (_tabId: number, request: { action: string }) =>
      request.action === ContentActions.GetSnapshot ? liveSnapshot : { ok: true },
    ),
    on: vi.fn(),
    start: vi.fn(),
  } as unknown as IMessageBus;
  const job = makeJob();
  const jobStore = { get: () => job } as IJobStore;
  return { inner, job, jobStore, liveSnapshot };
}

describe("PolicyGatedMessageBus", () => {
  it("reuses approval only for the exact page and code being injected", async () => {
    const { inner, job, jobStore } = makeBus();
    const review = vi.fn(async () => ({ allowed: true, reason: "passed" }));
    const bus = new PolicyGatedMessageBus({
      inner,
      jobStore,
      review,
      hashCode: async (css, js) => `${css}|${js}`,
      approvedDestinations: async () => [],
      saveConsent: async () => undefined,
      persistJob: vi.fn(),
    });
    const code = { css: "h1{color:blue}", js: "" };

    await bus.reviewBeforeMode(job, job.url, "<html><body></body></html>", code.css, code.js);
    await bus.sendToTab(7, {
      action: ContentActions.Inject,
      mod: { id: job.modId, ...code } as ModRecord,
    });

    expect(review).toHaveBeenCalledOnce();
    expect(inner.sendToTab).toHaveBeenCalledTimes(2);
  });

  it("re-reviews changed code and refuses the injection when the new review blocks", async () => {
    const { inner, job, jobStore } = makeBus();
    const review = vi.fn(async ({ js }: { js: string }) => ({
      allowed: !js.includes("unsafe"),
      reason: "R4.3 blocked",
    }));
    const bus = new PolicyGatedMessageBus({
      inner,
      jobStore,
      review,
      hashCode: async (css, js) => `${css}|${js}`,
      approvedDestinations: async () => [],
      saveConsent: async () => undefined,
      persistJob: vi.fn(),
    });
    const initial = { css: "", js: "" };
    await bus.reviewBeforeMode(job, job.url, "<html><body></body></html>", initial.css, initial.js);

    await expect(
      bus.sendToTab(7, {
        action: ContentActions.Inject,
        mod: { id: job.modId, css: "", js: 'eval("unsafe")' } as ModRecord,
      }),
    ).rejects.toThrow("R4.3 blocked");

    expect(review).toHaveBeenCalledTimes(2);
    expect(inner.sendToTab).toHaveBeenCalledTimes(1);
  });

  it("waits for consent and reviews only the exact code and destination again", async () => {
    const { job } = makeBus();
    let approvedDestinations: string[] = [];
    const review = vi.fn(async ({ approvedDestinations }: { approvedDestinations: string[] }) =>
      approvedDestinations.includes("https://api.example.test")
        ? { allowed: true, reason: "approved" }
        : {
            allowed: false,
            reason: "consent required",
            consentRequest: { destinations: ["https://api.example.test"] },
          },
    );
    const consentBus = new PolicyGatedMessageBus({
      inner: {} as IMessageBus,
      jobStore: { get: () => job } as IJobStore,
      review,
      hashCode: async (css, js) => `${css}|${js}`,
      approvedDestinations: async () => approvedDestinations,
      saveConsent: vi.fn(async (_codeHash, _pageOrigin, destinations) => {
        approvedDestinations = destinations;
      }),
      persistJob: vi.fn(),
    });

    const reviewPromise = consentBus.reviewBeforeMode(
      job,
      job.url,
      "<html></html>",
      "h1{color:blue}",
      "",
    );
    await vi.waitFor(() => expect(job.step).toBe(JobStep.AwaitingPolicyConsent));
    const changedRequest = await consentBus.approvePolicyConsent("changed-hash", [
      "https://api.example.test",
    ]);
    expect(changedRequest).toEqual({
      ok: false,
      error: "The consent request changed; approval was not recorded.",
    });
    const approval = await consentBus.approvePolicyConsent("h1{color:blue}|", [
      "https://api.example.test",
    ]);

    expect(approval).toEqual({ ok: true });
    await expect(reviewPromise).resolves.toEqual({ allowed: true, reason: "approved" });
    expect(review).toHaveBeenCalledTimes(2);
    expect(review.mock.calls[1]?.[0].approvedDestinations).toEqual([
      "https://api.example.test",
    ]);
  });
});
