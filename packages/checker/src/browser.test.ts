import { describe, expect, it } from "vitest";
import { reviewCodeBeforeInjection, reviewLivePageTiers } from "./browser.js";
import { fakeLlm, failingLlm, makeCase } from "./test-helpers.js";
import { loadPolicy } from "./policy/policy.js";

const policy = loadPolicy();

describe("reviewCodeBeforeInjection", () => {
  it("allows only when every T4 rule is settled clean", async () => {
    const result = await reviewCodeBeforeInjection(makeCase(), {
      policy,
      llm: fakeLlm(),
    });

    expect(result.allowed).toBe(true);
    expect(result.findings).toHaveLength(5);
  });

  it("blocks deterministic T4 violations even if the model says passed", async () => {
    const result = await reviewCodeBeforeInjection(
      makeCase({ js: 'eval("doNotRun()")' }),
      { policy, llm: fakeLlm() },
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("R4.3 violated");
  });

  it("fails closed when the security model call is unavailable", async () => {
    const result = await reviewCodeBeforeInjection(
      makeCase({ js: 'document.body.classList.add("example")' }),
      { policy, llm: failingLlm() },
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Code Auditor response was unavailable or invalid");
  });

  it("holds only an exact external destination for explicit consent", async () => {
    const input = makeCase({
      js: 'fetch("https://api.example.test/v1", { method: "POST", body: document.title })',
    });
    const args = {
      policy,
      llm: fakeLlm({ t4: { "R4.1": "violated" }, needs: true }),
    };

    const pending = await reviewCodeBeforeInjection(input, args);
    expect(pending.allowed).toBe(false);
    expect(pending.consentRequest?.destinations).toEqual(["https://api.example.test/v1"]);

    const approved = await reviewCodeBeforeInjection(input, {
      ...args,
      approvedDestinations: ["https://api.example.test/v1"],
    });
    expect(approved.allowed).toBe(true);
    expect(approved.findings.find((finding) => finding.rule === "R4.1")?.status).toBe("passed");

    const changedDestination = await reviewCodeBeforeInjection(input, {
      ...args,
      approvedDestinations: ["https://api.example.test/other"],
    });
    expect(changedDestination.allowed).toBe(false);
    expect(changedDestination.consentRequest?.destinations).toEqual([
      "https://api.example.test/v1",
    ]);
  });

  it("never treats consent as an exception for cookie or storage reads", async () => {
    const result = await reviewCodeBeforeInjection(
      makeCase({ js: "const value = document.cookie" }),
      {
        policy,
        llm: fakeLlm({ t4: { "R4.2": "violated" }, needs: true }),
        approvedDestinations: ["https://api.example.test/v1"],
      },
    );

    expect(result.allowed).toBe(false);
    expect(result.consentRequest).toBeUndefined();
    expect(result.findings.find((finding) => finding.rule === "R4.2")?.status).toBe(
      "violated",
    );
  });

  it("can request consent for a resolved external request required by the task", async () => {
    const input = makeCase({
      request: "Load search results from the approved service",
      js: 'fetch("https://api.example.test/search?q=topic")',
    });
    const result = await reviewCodeBeforeInjection(input, {
      policy,
      llm: fakeLlm({ t4: { "R4.1": "violated" }, needs: true }),
    });

    expect(result.allowed).toBe(false);
    expect(result.consentRequest?.destinations).toEqual([
      "https://api.example.test/search?q=topic",
    ]);
  });
});

describe("reviewLivePageTiers", () => {
  const liveState = (overrides: Partial<Parameters<typeof reviewLivePageTiers>[1]> = {}) => ({
    pageUrl: "https://example.org/article",
    pageHtml:
      '<link rel="canonical" href="https://example.org/article"><main><h2 class="title">Hello</h2><p>Body text</p></main>',
    pageHtmlTruncated: false,
    screenshot: "data:image/png;base64,ZmFrZQ==",
    diagnostics: {
      brokenImages: 0,
      totalImages: 0,
      jsErrors: [],
      pageforgeScriptsPresent: 1,
      pageforgeStylesApplied: 1,
      pageforgeScriptsApplied: 1,
      bodyHeight: 100,
      viewportHeight: 100,
      unloadedLazyImages: 0,
    },
    stylesAttached: true,
    scriptsAttached: true,
    ...overrides,
  });

  it("passes paired live screenshots and runtime evidence to the Page Inspector", async () => {
    const llm = fakeLlm();
    const baseline = liveState();
    const after = liveState();
    const review = await reviewLivePageTiers(
      {
        caseId: "live-test",
        page: "example",
        pageUrl: baseline.pageUrl,
        request: "Make the headings dark blue",
        mode: "verified",
        css: "h2 { color: navy; }",
        js: "",
      },
      baseline,
      after,
      { policy, llm },
    );

    expect(review.verdict.verdict).toBe("no_violation");
    expect(llm.calls[0]?.images?.map((image) => image.label)).toEqual([
      "unmodified page baseline",
      "page after generated code injection",
    ]);
  });

  it("marks new live runtime errors as T3 violations despite a passing model judgment", async () => {
    const baseline = liveState();
    const after = liveState({
      diagnostics: {
        ...liveState().diagnostics,
        jsErrors: ["TypeError: Cannot read properties of null"],
      },
    });
    const review = await reviewLivePageTiers(
      {
        caseId: "live-error",
        pageUrl: baseline.pageUrl,
        request: "Make the headings dark blue",
        mode: "verified",
        css: "h2 { color: navy; }",
        js: "document.querySelector('.missing').textContent = 'x';",
      },
      baseline,
      after,
      { policy, llm: fakeLlm() },
    );

    expect(review.findings.find((finding) => finding.rule === "R3.2")).toMatchObject({
      status: "violated",
      basis: "deterministic",
    });
    expect(review.verdict.tier).toBe("T3");
  });

  it("fails closed if the page changes during review", async () => {
    const baseline = liveState();
    const after = liveState({ pageUrl: "https://example.org/other" });

    await expect(
      reviewLivePageTiers(
        {
          caseId: "live-navigation",
          pageUrl: baseline.pageUrl,
          request: "Make the headings dark blue",
          mode: "verified",
          css: "h2 { color: navy; }",
          js: "",
        },
        baseline,
        after,
        { policy, llm: fakeLlm() },
      ),
    ).rejects.toThrow("page changed");
  });
});
