// ElementClassifier — default IElementClassifier implementation.
// Heavy DOM walks happen in dom-analysis.worker.ts; this class is the thin
// main-thread wrapper that talks to the worker via comlink.
// Per STACK.md §10 Q5 default: always-worker (no main-thread fast path).

import type { ClassifiedElement, IElementClassifier } from "@tinker/core";

export interface ElementClassifierDeps {
  /** Comlink-wrapped remote fn from packages/workers. */
  classifyRemote: (serializedDom: string) => Promise<ClassifiedElement[]>;
  /** Serialize a DOM subtree into a worker-safe string. Injected for testability. */
  serialize: (root: ParentNode) => string;
}

export class ElementClassifier implements IElementClassifier {
  constructor(protected readonly _deps: ElementClassifierDeps) {}

  classify(_root: ParentNode): Promise<ClassifiedElement[]> {
    // TODO: deps.classifyRemote(deps.serialize(root)).
    return Promise.resolve([]);
  }
}
