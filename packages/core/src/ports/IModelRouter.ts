// IModelRouter — picks a model for a generation request.
// "auto" delegates to AutoModelRouter (which calls the classifier prompt and
// maps SIMPLE→Sonnet, COMPLEX→Opus). Forced overrides bypass the classifier.

import type { ModelId } from "../models/ids.js";
import type { ModelOverride } from "../models/types.js";

export interface IModelRouter {
  pickModel(prompt: string, override: ModelOverride): Promise<ModelId>;
}
