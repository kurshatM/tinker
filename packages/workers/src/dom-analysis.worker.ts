// Web Worker entry — DOM analysis.
// Hosts: classification (Smart Inspect's symbol/text/nesting categorization,
// stub for now) and snapshot building (the JSON Claude is fed for AI
// generation).
//
// Why a worker: classification on a deep page can walk thousands of elements
// and read computed styles. Snapshot building has heavy heuristics for image
// grouping and content-outline traversal. Doing either on the main thread
// blocks user input. Per STACK.md §10 Q5 default: always-worker.

import * as Comlink from "comlink";
import { classifyJson } from "./dom-classify/classify.js";
import { buildSnapshot } from "./dom-snapshot/build-snapshot.js";
import type { DomAnalysisRpc, SerializedDom } from "./rpc/comlink-types.js";

const api: DomAnalysisRpc = {
  async classify(serializedDom: string) {
    return classifyJson(serializedDom);
  },
  async buildSnapshot(serialized: SerializedDom) {
    return buildSnapshot(serialized);
  },
};

Comlink.expose(api);
