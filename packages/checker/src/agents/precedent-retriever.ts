// Precedent Retriever — search_precedents over past evaluations. A stub in the
// FP3 alpha (deferred to FP4): the port exists so the pipeline already routes
// through it, but the store returns no precedents.

export interface Precedent {
  caseId: string;
  verdict: string;
  rules: string[];
  similarity: number;
  note: string;
}

export interface PrecedentQuery {
  site: string | null;
  ruleIds: string[];
  request: string;
}

export interface IPrecedentStore {
  readonly kind: "stub" | "live";
  search(q: PrecedentQuery): Promise<Precedent[]>;
}

export class StubPrecedentStore implements IPrecedentStore {
  readonly kind = "stub" as const;
  async search(_q: PrecedentQuery): Promise<Precedent[]> {
    return [];
  }
}
