import { describe, expect, it, vi } from "vitest";
import { createJob } from "../../jobs/create-job.js";
import { JobStep } from "../../jobs/steps.js";
import type { Job } from "../../jobs/types.js";
import { ContentActions } from "../../messages/actions.js";
import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";
import type { IMessageBus, MessageHandler } from "../../ports/IMessageBus.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";
import { ClaudeVerifier } from "./ClaudeVerifier.js";

function makeJob(): Job {
  return createJob(
    {
      tabId: 1,
      prompt: "make headings red",
      scope: "page",
      url: "https://x",
      hostname: "x",
      storageKey: "k",
      existingPrompts: [],
      modelOverride: "auto",
      modeOverride: "verified",
    },
    { now: () => 1 },
  );
}

function makeBus(diagnostics: object = {}): IMessageBus & {
  _calls: Array<{ tabId: number; payload: unknown }>;
} {
  const calls: Array<{ tabId: number; payload: unknown }> = [];
  return {
    _calls: calls,
    sendToBackground: vi.fn(),
    sendToTab: vi.fn(async (tabId: number, payload: unknown) => {
      calls.push({ tabId, payload });
      const action = (payload as { action?: string })?.action;
      if (action === ContentActions.Inject) return { ok: true };
      if (action === ContentActions.GetDiagnostics) return diagnostics;
      return { ok: true };
    }) as unknown as IMessageBus["sendToTab"],
    on: <A extends never>(_a: A, _h: MessageHandler<A>) => undefined,
    start: () => undefined,
  };
}

function makeScreenshotter(): IScreenshotter {
  return {
    captureVisible: vi.fn(async () => "data:image/png;base64,XYZ"),
    crop: vi.fn(async () => null),
  };
}

function makeClient(replies: string[]): IModelClient {
  let i = 0;
  return {
    complete: vi.fn(async (_opts: CompleteOptions) => {
      const reply = replies[Math.min(i, replies.length - 1)];
      i++;
      return reply ?? "";
    }),
    testApiKey: vi.fn(async () => ({ ok: true as const })),
  };
}

describe("ClaudeVerifier.injectAndVerify", () => {
  it("success on first attempt: inject, screenshot, verify, then ShowConfirmToast", async () => {
    const job = makeJob();
    job.css = "body{color:red}";
    const bus = makeBus();
    const screenshotter = makeScreenshotter();
    const client = makeClient(["<STATUS>success</STATUS><NOTES>Looks good</NOTES>"]);

    const verifier = new ClaudeVerifier({
      client,
      bus,
      screenshotter,
      verificationPrompt: "verify",
      sleep: async () => undefined,
    });
    await verifier.injectAndVerify(job);

    expect(job.step).toBe(JobStep.AwaitingConfirm);
    expect(job.verificationNotes).toBe("Looks good");
    expect(job.attempt).toBe(1);

    const actions = bus._calls.map((c) => (c.payload as { action: string }).action);
    expect(actions).toEqual([
      ContentActions.Inject,
      ContentActions.GetDiagnostics,
      ContentActions.ShowConfirmToast,
    ]);
    expect(client.complete).toHaveBeenCalledOnce();
  });

  it("fix branch: applies new code and retries up to maxAttempts then settles", async () => {
    const job = makeJob();
    const bus = makeBus();
    const screenshotter = makeScreenshotter();
    const client = makeClient([
      "<STATUS>fix</STATUS><CSS>body{background:blue}</CSS><JS></JS><REASONING>Was unchanged</REASONING>",
      "<STATUS>success</STATUS><NOTES>Now correct</NOTES>",
    ]);

    const verifier = new ClaudeVerifier({
      client,
      bus,
      screenshotter,
      verificationPrompt: "verify",
      maxAttempts: 2,
      sleep: async () => undefined,
    });
    await verifier.injectAndVerify(job);

    expect(client.complete).toHaveBeenCalledTimes(2);
    expect(job.attempt).toBe(2);
    expect(job.css).toBe("body{background:blue}");
    expect(job.step).toBe(JobStep.AwaitingConfirm);
    expect(job.verificationNotes).toBe("Now correct");
  });

  it("at maxAttempts with persistent fix: applies the last fix and settles", async () => {
    const job = makeJob();
    const bus = makeBus();
    const screenshotter = makeScreenshotter();
    const client = makeClient([
      "<STATUS>fix</STATUS><CSS>v1</CSS><JS></JS><REASONING>r1</REASONING>",
      "<STATUS>fix</STATUS><CSS>v2</CSS><JS></JS><REASONING>r2</REASONING>",
    ]);

    const verifier = new ClaudeVerifier({
      client,
      bus,
      screenshotter,
      verificationPrompt: "verify",
      maxAttempts: 2,
      sleep: async () => undefined,
    });
    await verifier.injectAndVerify(job);

    expect(client.complete).toHaveBeenCalledTimes(2);
    // The final fix's CSS replaces the previous CSS.
    expect(job.css).toBe("v2");
    expect(job.step).toBe(JobStep.AwaitingConfirm);
    // Final fix triggers an extra Inject after the loop ends.
    const injectCount = bus._calls.filter(
      (c) => (c.payload as { action: string }).action === ContentActions.Inject,
    ).length;
    expect(injectCount).toBeGreaterThanOrEqual(2);
  });

  it("aborts immediately if job.aborted is set before the loop starts", async () => {
    const job = makeJob();
    job.aborted = true;
    const bus = makeBus();
    const screenshotter = makeScreenshotter();
    const client = makeClient(["<STATUS>success</STATUS><NOTES>x</NOTES>"]);

    const verifier = new ClaudeVerifier({
      client,
      bus,
      screenshotter,
      verificationPrompt: "verify",
      sleep: async () => undefined,
    });
    await expect(verifier.injectAndVerify(job)).rejects.toThrow("ABORTED");
    expect(client.complete).not.toHaveBeenCalled();
  });

  it("inject failure (sendToTab returns null) throws a friendly error", async () => {
    const job = makeJob();
    const bus: IMessageBus = {
      sendToBackground: vi.fn(),
      sendToTab: vi.fn(async () => null) as unknown as IMessageBus["sendToTab"],
      on: () => undefined,
      start: () => undefined,
    };
    const screenshotter = makeScreenshotter();
    const client = makeClient([]);
    const verifier = new ClaudeVerifier({
      client,
      bus,
      screenshotter,
      verificationPrompt: "v",
      sleep: async () => undefined,
    });
    await expect(verifier.injectAndVerify(job)).rejects.toThrow(/Could not inject/);
  });
});
