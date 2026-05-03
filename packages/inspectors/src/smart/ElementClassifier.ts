// ElementClassifier — main-thread thin wrapper around the worker classify
// pass. Hands a serialized DOM tree to an injected remote function and
// returns its ClassifiedElement[]. Heavy work happens off-thread; this class
// is constructor-injected with both the serializer and the remote function
// so it stays testable without a worker or document.

import type { ClassifiedElement, IElementClassifier } from "@tinker/core";

export interface ElementClassifierDeps {
  /** Comlink-wrapped remote fn from packages/workers. */
  classifyRemote: (serializedDom: string) => Promise<ClassifiedElement[]>;
  /** Serialize a DOM subtree into a worker-safe JSON string. */
  serialize: (root: ParentNode) => string;
}

export class ElementClassifier implements IElementClassifier {
  constructor(protected readonly _deps: ElementClassifierDeps) {}

  classify(root: ParentNode): Promise<ClassifiedElement[]> {
    return this._deps.classifyRemote(this._deps.serialize(root));
  }
}
