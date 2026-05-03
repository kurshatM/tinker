// Typed RPC contracts for each worker. Keeping the contract here rather than
// next to the worker entry file means the *consumer* side (smart inspector,
// content script) can import only the type, not the worker entry, and avoid
// pulling worker-only deps into the main bundle.

import type { ClassifiedElement, DomSnapshot } from "@tinker/core";

/**
 * Serialized DOM payload sent from the main thread to the analysis worker.
 * The main thread is the only place that can read `document`; the worker
 * crunches the serialized form into a snapshot off-thread.
 */
export interface SerializedDom {
  title: string;
  url: string;
  viewport: { width: number; height: number };
  images: SerializedImage[];
  /** Outline of the main content container (or null if none was found). */
  content: SerializedContentNode | null;
}

export interface SerializedImage {
  src: string;
  dataSrc: string | null;
  dataLazySrc: string | null;
  dataOriginal: string | null;
  classes: string[];
  loading: string;
  /** Parent's tag-and-first-class selector, e.g. "div.gallery". */
  parentSelector: string;
  /** Index in the parent's children list (used to derive nth-of-type). */
  parentIndex: number;
  parentTag: string;
}

export interface SerializedContentNode {
  tag: string;
  id: string;
  classes: string[];
  /** Set on image nodes only. */
  src?: string;
  dataSrc?: string;
  children: SerializedContentNode[];
}

/**
 * Per-element payload sent from the main thread to the analysis worker for
 * Smart Inspect classification. The main thread is the only place that can
 * read a live `Element`; the worker walks the serialized tree off-thread.
 *
 * `directText` is the immediate (not descendant) trimmed text content; the
 * worker uses it to detect text-bearing leaves and icon-font glyphs.
 *
 * `selector` is a stable selector path the worker echoes back so the
 * main-thread highlighter can bind classifications to live elements.
 */
export interface SerializedClassifyNode {
  tag: string;
  id: string;
  classes: string[];
  directText: string;
  rect: { x: number; y: number; width: number; height: number };
  /** Set on `<img>` only. */
  naturalWidth?: number;
  naturalHeight?: number;
  selector: string;
  children: SerializedClassifyNode[];
}

/** Surface exposed by `dom-analysis.worker.ts` via Comlink. */
export interface DomAnalysisRpc {
  /**
   * Walk a serialized DOM tree (JSON-encoded `SerializedClassifyNode`) and
   * return one `ClassifiedElement` per node. Categories are
   * `symbol | text | neutral`; nesting depth counts same-category ancestors
   * (capped — see `MAX_TINT_DEPTH` in the impl).
   */
  classify(serializedDom: string): Promise<ClassifiedElement[]>;

  /** Build the JSON snapshot Claude is fed for AI generation. */
  buildSnapshot(serialized: SerializedDom): Promise<DomSnapshot>;
}

/** Surface exposed by `screenshot-postprocess.worker.ts` via Comlink. */
export interface ScreenshotPostprocessRpc {
  /** Crop a region of a PNG dataURL into a new PNG dataURL. */
  crop(args: {
    dataUrl: string;
    rect: { x: number; y: number; width: number; height: number };
    devicePixelRatio: number;
  }): Promise<string | null>;

  /** Downscale a PNG dataURL to a max edge (used to shrink screenshots before /v1/messages). */
  downscale(args: { dataUrl: string; maxEdge: number }): Promise<string>;
}
