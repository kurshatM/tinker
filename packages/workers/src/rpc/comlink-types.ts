// Typed RPC contracts for each worker. Keeping the contract here rather than
// next to the worker entry file means the *consumer* side (smart inspector,
// content script) can import only the type, not the worker entry, and avoid
// pulling worker-only deps into the main bundle.

import type { ClassifiedElement, DomSnapshot } from "@tinker/core";

/** Surface exposed by `dom-analysis.worker.ts` via Comlink. */
export interface DomAnalysisRpc {
  /**
   * Walk a serialized DOM tree and return tinted-overlay classifications.
   * `serializedDom` is whatever shape `inspectors/.../ElementClassifier`'s
   * serializer produced — typically a flat list of selector+rect+attrs.
   */
  classify(serializedDom: string): Promise<ClassifiedElement[]>;

  /** Build the JSON snapshot Claude is fed for AI generation. */
  buildSnapshot(serializedDom: string): Promise<DomSnapshot>;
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
