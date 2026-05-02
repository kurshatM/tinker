// IJobQueue — FIFO queue of pending QueueEntry items.
// Direct port of v1's queue.js. The queue runs after the active job resolves;
// it's distinct from IJobStore.

import type { QueueEntry } from "../messages/types.js";

export interface IJobQueue {
  list(): QueueEntry[];
  add(item: Omit<QueueEntry, "id">): QueueEntry;
  edit(id: string, prompt: string): void;
  remove(id: string): void;
  /** Pop the next item if there is one. Returns null when empty. */
  shift(): QueueEntry | null;
  persist(): Promise<void>;
  restore(): Promise<void>;
}
