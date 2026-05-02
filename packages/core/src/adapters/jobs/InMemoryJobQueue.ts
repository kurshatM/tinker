// InMemoryJobQueue — IJobQueue with write-through persistence.
// Direct port of v1's `src/background/queue.js`.

import type { QueueEntry } from "../../messages/types.js";
import type { IBrowserAdapter } from "../../ports/IBrowserAdapter.js";
import type { IJobQueue } from "../../ports/IJobQueue.js";

const DEFAULT_KEY = "jobQueue";

export interface InMemoryJobQueueDeps {
  browserAdapter: IBrowserAdapter;
  storageKey?: string;
  /** ID generator — injectable for deterministic tests. */
  newId?: () => string;
}

export class InMemoryJobQueue implements IJobQueue {
  private items: QueueEntry[] = [];
  private readonly key: string;
  private readonly newId: () => string;

  constructor(protected readonly _deps: InMemoryJobQueueDeps) {
    this.key = _deps.storageKey ?? DEFAULT_KEY;
    this.newId = _deps.newId ?? (() => `q_${Date.now()}`);
  }

  list(): QueueEntry[] {
    return this.items;
  }

  add(item: Omit<QueueEntry, "id">): QueueEntry {
    const entry: QueueEntry = { id: this.newId(), ...item };
    this.items.push(entry);
    void this.persist();
    return entry;
  }

  edit(id: string, prompt: string): void {
    const item = this.items.find((q) => q.id === id);
    if (!item) return;
    item.prompt = prompt;
    void this.persist();
  }

  remove(id: string): void {
    this.items = this.items.filter((q) => q.id !== id);
    void this.persist();
  }

  shift(): QueueEntry | null {
    const next = this.items.shift() ?? null;
    void this.persist();
    return next;
  }

  async persist(): Promise<void> {
    await this._deps.browserAdapter.storage.local.set({ [this.key]: this.items });
  }

  async restore(): Promise<void> {
    const stored = await this._deps.browserAdapter.storage.local.get<QueueEntry[]>(this.key);
    const value = stored[this.key];
    this.items = Array.isArray(value) ? value : [];
  }
}
