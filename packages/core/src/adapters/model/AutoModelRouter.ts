// AutoModelRouter — calls the classifier prompt to label SIMPLE/COMPLEX, then
// returns Sonnet for SIMPLE, Opus for COMPLEX. Forced overrides bypass.
// Direct port of v1's `classifyComplexity` + `getModelForComplexity` from
// `src/background/api.js`.

import { ModelId } from "../../models/ids.js";
import type { ComplexityClass, ModelOverride } from "../../models/types.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IModelRouter } from "../../ports/IModelRouter.js";

const CLASSIFIER_TIMEOUT_MS = 5000;
const CLASSIFIER_MAX_TOKENS = 10;

export interface AutoModelRouterDeps {
  client: IModelClient;
  classifierPrompt: string;
  /** Failure-mode default — v1 falls back to COMPLEX (Opus) on classifier error. */
  fallback?: ComplexityClass;
}

export class AutoModelRouter implements IModelRouter {
  constructor(protected readonly _deps: AutoModelRouterDeps) {}

  async pickModel(prompt: string, override: ModelOverride): Promise<ModelId> {
    if (override === "opus") return ModelId.Opus;
    if (override === "sonnet") return ModelId.Sonnet;
    if (override === "haiku") return ModelId.Haiku;

    // override === "auto": classify and route.
    const complexity = await this.classify(prompt);
    return complexity === "SIMPLE" ? ModelId.Sonnet : ModelId.Opus;
  }

  private async classify(prompt: string): Promise<ComplexityClass> {
    try {
      const result = await this._deps.client.complete({
        model: ModelId.Sonnet,
        system: this._deps.classifierPrompt,
        content: prompt,
        maxTokens: CLASSIFIER_MAX_TOKENS,
        timeoutMs: CLASSIFIER_TIMEOUT_MS,
      });
      const word = result.trim().toUpperCase();
      return word === "COMPLEX" ? "COMPLEX" : "SIMPLE";
    } catch (err) {
      console.log(
        "[Tinker] Classifier failed, defaulting to",
        this._deps.fallback ?? "COMPLEX",
        ":",
        (err as { message?: string })?.message,
      );
      return this._deps.fallback ?? "COMPLEX";
    }
  }
}
