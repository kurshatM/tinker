// InMemoryJobQueue — IJobQueue with write-through persistence.
// Direct port of v1's `background/queue.js`.

import type { QueueEntry } from "../../messages/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IJobQueue } from "../../ports/IJobQueue.js";

export interface InMemoryJobQueueDeps {
  browserAdapter: IBrowserAdapter;
  storageKey?: string;
  /** ID generator — injectable for deterministic tests. */
  newId?: () => string;
}

export class InMemoryJobQueue implements IJobQueue {
  private items: QueueEntry[] = [];

  constructor(protected readonly _deps: InMemoryJobQueueDeps) {}

  list(): QueueEntry[] {
    return this.items;
  }

  add(_item: Omit<QueueEntry, "id">): QueueEntry {
    // TODO: { id: newId() ?? "q_" + Date.now(), …item }, push, persist.
    return { ...(_item as Omit<QueueEntry, "id">), id: "" } as QueueEntry;
  }

  edit(_id: string, _prompt: string): void {
    // TODO.
  }

  remove(_id: string): void {
    // TODO.
  }

  shift(): QueueEntry | null {
    // TODO: this.items.shift() ?? null, persist.
    return null;
  }

  persist(): Promise<void> {
    // TODO: storage.set({ jobQueue: this.items }).
    return Promise.resolve();
  }

  restore(): Promise<void> {
    // TODO: storage.get("jobQueue") -> this.items.
    return Promise.resolve();
  }
}
