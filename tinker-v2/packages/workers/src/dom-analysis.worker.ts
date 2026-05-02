// Web Worker entry — DOM analysis.
// Hosts: classification (Smart Inspect's symbol/text/nesting categorization)
// and snapshot building (the JSON Claude is fed for AI generation).
//
// Why a worker: classification on a deep page can walk thousands of elements
// and read computed styles. Doing that on the main thread blocks user input.
// Per STACK.md §10 Q5 default: always-worker (no main-thread fast path).

import type { DomAnalysisRpc } from "./rpc/comlink-types.js";

const api: DomAnalysisRpc = {
  classify(_serializedDom: string) {
    // TODO: parse the serialized form, classify each element as
    // symbol/text/neutral, compute nesting depth within same-category ancestors.
    return Promise.resolve([]);
  },
  buildSnapshot(_serializedDom: string) {
    // TODO: reproduce v1's getDomSnapshot() against the serialized form:
    // image grouping, content outline walk, image samples.
    return Promise.resolve({
      title: "",
      url: "",
      viewport: "",
      imageSelector: "",
      imageCount: 0,
      exampleSrc: "",
      hasLazyImages: false,
      imageSamples: [],
      contentOutline: "",
    });
  },
};

// TODO: import * as Comlink from "comlink"; Comlink.expose(api);
void api;
