import { describe, expect, it, vi } from "vitest";
import {
  ContentActions,
  JobStep,
  ModelId,
  type CompleteOptions,
  type IJobStore,
  type IMessageBus,
  type IModelClient,
  type IModelRouter,
  type Job,
  type ModelOverride,
} from "@tinker/core";
import { AiInspector } from "./AiInspector.js";
import type { Mode } from "./modes/Mode.js";

function makeBus(): IMessageBus & { _calls: Array<{ tabId: number; payload: unknown }> } {
  const calls: Array<{ tabId: number; payload: unknown }> = [];
  return {
    _calls: calls,
    sendToBackground: vi.fn(),
    sendToTab: vi.fn(async (tabId: number, payload: unknown) => {
      calls.push({ tabId, payload });
      return { ok: true };
    }) as unknown as IMessageBus["sendToTab"],
    on: () => undefined,
    start: () => undefined,
  };
}

function makeJobStore(): IJobStore & { _job: Job | null } {
  let job: Job | null = null;
  return {
    get _job() {
      return job;
    },
    set _job(v) {
      job = v;
    },
    get: () => job,
    set: (j: Job) => {
      job = j;
    },
    clear: () => {
      job = null;
    },
    persist: () => Promise.resolve(),
    restore: () => Promise.resolve(null),
  };
}

function makeRouter(model: ModelId = ModelId.Sonnet): IModelRouter & {
  _calls: ModelOverride[];
} {
  const calls: ModelOverride[] = [];
  return {
    _calls: calls,
    pickModel: vi.fn(async (_p: string, override: ModelOverride) => {
      calls.push(override);
      return model;
    }),
  };
}

function makeClient(reply: string): IModelClient {
  return {
    complete: vi.fn(async (_opts: CompleteOptions) => reply),
    testApiKey: vi.fn(async () => ({ ok: true as const })),
  };
}

function makeMode(id: "quick" | "verified" | "perfected", run = vi.fn(async () => undefined)): Mode {
  return { id, run };
}

const baseCtx = {
  tabId: 7,
  url: "https://x",
  hostname: "x",
  scope: "page" as const,
  storageKey: "k",
  existingPrompts: [],
  modelOverride: "auto" as const,
  modeOverride: "verified" as const,
  prompt: "make headings red",
  domSnapshot: '{"title":"X"}',
};

describe("AiInspector.activate", () => {
  it("classifies, generates, and runs the verified mode strategy", async () => {
    const verifiedRun = vi.fn<(j: Job) => Promise<void>>(async () => undefined);
    const inspector = new AiInspector({
      client: makeClient("<CSS>body{}</CSS><JS>console.log(1)</JS>"),
      router: makeRouter(ModelId.Sonnet),
      bus: makeBus(),
      jobStore: makeJobStore(),
      generationPrompt: "gen",
      resolveMode: (id) => makeMode(id, verifiedRun),
    });

    await inspector.activate(baseCtx);

    expect(verifiedRun).toHaveBeenCalledOnce();
    const passedJob = verifiedRun.mock.calls[0]![0] as unknown as Job;
    expect(passedJob.css).toBe("body{}");
    expect(passedJob.js).toBe("console.log(1)");
    expect(passedJob.model).toBe(ModelId.Sonnet);
    expect(passedJob.prompt).toBe("make headings red");
  });

  it("throws when prompt or domSnapshot is missing", async () => {
    const inspector = new AiInspector({
      client: makeClient(""),
      router: makeRouter(),
      bus: makeBus(),
      jobStore: makeJobStore(),
      resolveMode: () => makeMode("quick"),
    });
    await expect(
      inspector.activate({ ...baseCtx, prompt: "" }),
    ).rejects.toThrow(/requires prompt/);
    await expect(
      inspector.activate({ ...baseCtx, domSnapshot: "" }),
    ).rejects.toThrow(/requires prompt and domSnapshot/);
  });

  it("Quick override skips the verifier (Quick mode is what gets resolved)", async () => {
    const quickRun = vi.fn(async () => undefined);
    const verifiedRun = vi.fn(async () => undefined);
    const inspector = new AiInspector({
      client: makeClient("<CSS>x</CSS><JS></JS>"),
      router: makeRouter(),
      bus: makeBus(),
      jobStore: makeJobStore(),
      resolveMode: (id) => (id === "quick" ? makeMode(id, quickRun) : makeMode(id, verifiedRun)),
    });

    await inspector.activate({ ...baseCtx, modeOverride: "quick" });
    expect(quickRun).toHaveBeenCalledOnce();
    expect(verifiedRun).not.toHaveBeenCalled();
  });

  it("propagates router's choice to job.model and to client.complete", async () => {
    const client = makeClient("<CSS>x</CSS><JS></JS>");
    const inspector = new AiInspector({
      client,
      router: makeRouter(ModelId.Opus),
      bus: makeBus(),
      jobStore: makeJobStore(),
      resolveMode: (id) => makeMode(id),
    });

    await inspector.activate(baseCtx);
    const completeCall = (client.complete as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as
      | CompleteOptions
      | undefined;
    expect(completeCall?.model).toBe(ModelId.Opus);
  });

  it("sends ShowFixingSpinner to the active tab before generation", async () => {
    const bus = makeBus();
    const inspector = new AiInspector({
      client: makeClient("<CSS>x</CSS><JS></JS>"),
      router: makeRouter(),
      bus,
      jobStore: makeJobStore(),
      resolveMode: (id) => makeMode(id),
    });

    await inspector.activate(baseCtx);
    const actions = bus._calls.map((c) => (c.payload as { action: string }).action);
    expect(actions).toContain(ContentActions.ShowFixingSpinner);
  });

  it("empty CSS+JS generation surfaces a friendly error and sets job.step=Error", async () => {
    const jobStore = makeJobStore();
    const inspector = new AiInspector({
      client: makeClient("<CSS></CSS><JS></JS>"),
      router: makeRouter(),
      bus: makeBus(),
      jobStore,
      resolveMode: (id) => makeMode(id),
    });

    await inspector.activate(baseCtx);
    const job = jobStore.get();
    expect(job?.step).toBe(JobStep.Error);
    expect(job?.error).toMatch(/rephrasing/);
  });
});

describe("AiInspector.deactivate", () => {
  it("aborts the active job and removes the mod + toast", async () => {
    const bus = makeBus();
    const jobStore = makeJobStore();
    // Plant an active job:
    const inspector = new AiInspector({
      client: makeClient("<CSS>x</CSS><JS></JS>"),
      router: makeRouter(),
      bus,
      jobStore,
      resolveMode: (id) => makeMode(id),
    });
    await inspector.activate(baseCtx);
    const before = jobStore.get();
    expect(before).not.toBeNull();

    bus._calls.length = 0;
    await inspector.deactivate();

    const actions = bus._calls.map((c) => (c.payload as { action: string }).action);
    expect(actions).toEqual(
      expect.arrayContaining([ContentActions.RemoveMod, ContentActions.RemoveConfirmToast]),
    );
    expect(jobStore.get()).toBeNull();
  });
});
