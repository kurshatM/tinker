// IEmbedder — the seam through which precedent search turns text into vectors.
// Production: GeminiEmbedder (adapters/gemini-embedder.ts). Tests: a fake that
// hashes words. Vectors are unit length, so cosine similarity is a dot product.

/** "document" for a stored past decision, "query" for the case being decided. */
export type EmbedKind = "document" | "query";

export interface IEmbedder {
  /** Model id, saved next to every stored vector so mismatched vectors are never compared. */
  readonly model: string;
  /** Length of every vector this embedder returns. */
  readonly dimensions: number;
  /** One unit-length vector per text, in order. Throws on any failure (callers fail safe). */
  embed(texts: string[], kind: EmbedKind): Promise<number[][]>;
}
