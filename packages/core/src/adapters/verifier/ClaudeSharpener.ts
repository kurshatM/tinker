// ClaudeSharpener — ISharpener for Perfected mode. Crops modified elements,
// batches them (BATCH_SIZE=4, MAX_CALLS=3 per v1), asks Claude for moderate/
// major polish issues, appends fix CSS rules to job.css, re-injects.

import type { Job } from "../../jobs/types.js";
import type { IMessageBus } from "../../ports/IMessageBus.js";
import type { IModelClient } from "../../ports/IModelClient.js";
import type { IScreenshotter } from "../../ports/IScreenshotter.js";
import type { ISharpener } from "../../ports/ISharpener.js";

export interface ClaudeSharpenerDeps {
  client: IModelClient;
  screenshotter: IScreenshotter;
  bus: IMessageBus;
  sharpeningPrompt: string;
  batchSize?: number;
  maxCalls?: number;
}

export class ClaudeSharpener implements ISharpener {
  constructor(protected readonly _deps: ClaudeSharpenerDeps) {}

  run(_job: Job): Promise<void> {
    // TODO: getModifiedElements -> screenshot+crop -> N batched complete() calls ->
    // parseSharpening -> filter moderate|major -> append `selector { fix }` rules
    // to job.css -> inject -> final screenshot.
    return Promise.resolve();
  }
}
