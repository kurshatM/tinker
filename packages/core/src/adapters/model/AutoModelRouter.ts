// AutoModelRouter — calls the classifier prompt to label SIMPLE/COMPLEX, then
// returns Sonnet for SIMPLE, Opus for COMPLEX. Forced overrides bypass.
// Direct port of v1's `classifyComplexity` + `getModelForComplexity`.

import { ModelId } from "../../models/ids.js";
import type { ComplexityClass, ModelOverride } from "../../models/types.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IModelRouter } from "../../ports/IModelRouter.js";

export interface AutoModelRouterDeps {
  client: IModelClient;
  classifierPrompt: string;
  /** Failure-mode default — v1 falls back to COMPLEX (Opus) on classifier error. */
  fallback?: ComplexityClass;
}

export class AutoModelRouter implements IModelRouter {
  constructor(protected readonly _deps: AutoModelRouterDeps) {}

  pickModel(_prompt: string, _override: ModelOverride): Promise<ModelId> {
    // TODO: switch on override:
    //   "auto"    -> classify(prompt) -> SIMPLE? Sonnet : Opus
    //   "opus"    -> Opus
    //   "sonnet"  -> Sonnet
    //   "haiku"   -> Haiku
    return Promise.resolve(ModelId.Opus);
  }
}
