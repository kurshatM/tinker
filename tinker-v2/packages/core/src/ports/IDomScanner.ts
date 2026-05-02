// IDomScanner — produces the JSON DOM snapshot Claude is fed before code-gen.
// Heavy work (image-grouping heuristics, content-outline walk) runs off the
// main thread via dom-analysis.worker.ts. Today's snapshot.js logic ports here.

export interface DomSnapshot {
  title: string;
  url: string;
  viewport: string;
  imageSelector: string;
  imageCount: number;
  exampleSrc: string;
  hasLazyImages: boolean;
  imageSamples: Array<Record<string, string>>;
  contentOutline: string;
}

export interface IDomScanner {
  /** The string here is `JSON.stringify(snapshot)` — Claude consumes raw JSON. */
  snapshot(): Promise<string>;
  /** Structured form, for tests and the smart inspector. */
  snapshotStructured(): Promise<DomSnapshot>;
}
