// HashingEmbedder — an offline IEmbedder for tests: a hashed bag of words,
// L2-normalized. Texts sharing words get similar vectors, with no network and
// no key. Not used in production; it has no notion of meaning.

import type { EmbedKind, IEmbedder } from "../ports/IEmbedder.js";

function hash(word: string): number {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class HashingEmbedder implements IEmbedder {
  readonly model: string;
  calls = 0;
  constructor(
    readonly dimensions = 64,
    model = "test-hashing",
  ) {
    this.model = model;
  }

  async embed(texts: string[], _kind: EmbedKind): Promise<number[][]> {
    this.calls++;
    return texts.map((t) => {
      const v = new Array<number>(this.dimensions).fill(0);
      for (const w of t
        .toLowerCase()
        .split(/[^a-z0-9.]+/)
        .filter((x) => x.length > 2)) {
        const i = hash(w) % this.dimensions;
        v[i] = (v[i] as number) + 1;
      }
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / norm);
    });
  }
}
