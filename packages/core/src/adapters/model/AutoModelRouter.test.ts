import { describe, expect, it, vi } from "vitest";
import { ModelId } from "../../models/ids.js";
import type { CompleteOptions, IModelClient } from "../../ports/IModelClient.js";
import { AutoModelRouter } from "./AutoModelRouter.js";

function makeClient(reply: string | Error): IModelClient {
  return {
    complete: vi.fn(async (_opts: CompleteOptions) => {
      if (reply instanceof Error) throw reply;
      return reply;
    }),
    testApiKey: vi.fn(async () => ({ ok: true as const })),
  };
}

describe("AutoModelRouter", () => {
  it("opus override bypasses the classifier", async () => {
    const client = makeClient("");
    const router = new AutoModelRouter({ client, classifierPrompt: "" });
    expect(await router.pickModel("anything", "opus")).toBe(ModelId.Opus);
    expect(client.complete).not.toHaveBeenCalled();
  });

  it("sonnet override returns Sonnet without classifying", async () => {
    const client = makeClient("");
    const router = new AutoModelRouter({ client, classifierPrompt: "" });
    expect(await router.pickModel("x", "sonnet")).toBe(ModelId.Sonnet);
    expect(client.complete).not.toHaveBeenCalled();
  });

  it("haiku override returns Haiku without classifying", async () => {
    const client = makeClient("");
    const router = new AutoModelRouter({ client, classifierPrompt: "" });
    expect(await router.pickModel("x", "haiku")).toBe(ModelId.Haiku);
  });

  it("auto + COMPLEX classification → Opus", async () => {
    const client = makeClient("COMPLEX");
    const router = new AutoModelRouter({ client, classifierPrompt: "classify" });
    expect(await router.pickModel("rebuild the layout", "auto")).toBe(ModelId.Opus);
  });

  it("auto + SIMPLE classification → Sonnet", async () => {
    const client = makeClient("SIMPLE");
    const router = new AutoModelRouter({ client, classifierPrompt: "classify" });
    expect(await router.pickModel("make headings red", "auto")).toBe(ModelId.Sonnet);
  });

  it("auto + classifier reply with whitespace and lowercase still routes correctly", async () => {
    const client = makeClient("  complex  \n");
    const router = new AutoModelRouter({ client, classifierPrompt: "classify" });
    expect(await router.pickModel("x", "auto")).toBe(ModelId.Opus);
  });

  it("auto + classifier failure defaults to COMPLEX (Opus)", async () => {
    const client = makeClient(new Error("network"));
    const router = new AutoModelRouter({ client, classifierPrompt: "classify" });
    expect(await router.pickModel("x", "auto")).toBe(ModelId.Opus);
  });

  it("respects an explicit fallback when classifier fails", async () => {
    const client = makeClient(new Error("network"));
    const router = new AutoModelRouter({
      client,
      classifierPrompt: "classify",
      fallback: "SIMPLE",
    });
    expect(await router.pickModel("x", "auto")).toBe(ModelId.Sonnet);
  });

  it("auto invokes complete with the Sonnet model and classifier prompt", async () => {
    const client = makeClient("SIMPLE");
    const router = new AutoModelRouter({ client, classifierPrompt: "the-classifier-prompt" });
    await router.pickModel("p", "auto");
    expect(client.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        model: ModelId.Sonnet,
        system: "the-classifier-prompt",
        content: "p",
      }),
    );
  });
});
