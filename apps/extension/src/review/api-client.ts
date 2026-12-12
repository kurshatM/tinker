// Typed HTTP client for the Tinker Checker server (apps/server /v1 routes).
// The base URL and access token come from the options page (storage keys
// "checkerServerUrl" / "checkerApiToken"); this module never assumes a default host.

import type {
  ApiError,
  CaseDetailResponse,
  CaseStatus,
  CreateCaseRequest,
  CreateCaseResponse,
  DecisionRequest,
  DecisionResponse,
  GetEvaluationResponse,
  GetJobResponse,
  ListCasesResponse,
  ListEvaluationsResponse,
  PolicySummary,
  QueueResponse,
  RunCaseResponse,
  StatusResponse,
} from "@tinker/checker/api";

export class CheckerApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 for network failures. */
    readonly status: number,
    readonly kind: "network" | "http" | "parse",
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = "CheckerApiError";
  }
}

export interface CheckerClientOptions {
  /** Shared bearer token (the server's CHECKER_API_TOKEN), sent on every request. */
  token?: string | null;
  /** Override for tests. */
  fetch?: typeof fetch;
}

/** Strip whitespace and trailing slashes; reject anything that isn't http(s). */
export function normalizeServerUrl(
  raw: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Enter the grader server URL." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "That doesn't look like a URL (e.g. https://checker.example.com)." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "The server URL must start with http:// or https://." };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: "Leave out query strings and #fragments." };
  }
  return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "") };
}

/** Turn an error body + status into one readable sentence. */
export function describeHttpError(status: number, body: unknown): string {
  const err = body as Partial<ApiError> | null;
  const serverMessage = err && typeof err.error === "string" && err.error ? err.error : null;
  if (status === 401) {
    return `Unauthorized: ${serverMessage ?? "the server refused the access token"} Check the access token in Settings.`;
  }
  if (status === 503 && serverMessage) {
    return `Server unavailable: ${serverMessage}`;
  }
  const prefix =
    status === 404
      ? "Not found"
      : status === 409
        ? "Conflict"
        : status >= 500
          ? `Server error (${status})`
          : status === 400 || status === 422
            ? "Invalid request"
            : `HTTP ${status}`;
  return serverMessage ? `${prefix}: ${serverMessage}` : prefix;
}

export class CheckerClient {
  private readonly fetchImpl: typeof fetch;
  private readonly token: string | null;

  constructor(
    readonly baseUrl: string,
    opts: CheckerClientOptions = {},
  ) {
    // Bind so `this` isn't lost when the global fetch is stored on an object.
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
    this.token = opts.token?.trim() || null;
  }

  status(): Promise<StatusResponse> {
    return this.request<StatusResponse>("GET", "/v1/status");
  }

  policy(): Promise<PolicySummary> {
    return this.request<PolicySummary>("GET", "/v1/policy");
  }

  listCases(): Promise<ListCasesResponse> {
    return this.request<ListCasesResponse>("GET", "/v1/cases");
  }

  /** The reviewer queue (FP4): every case with its status. */
  queue(status?: CaseStatus): Promise<QueueResponse> {
    const qs = status ? `?${new URLSearchParams({ status }).toString()}` : "";
    return this.request<QueueResponse>("GET", `/v1/queue${qs}`);
  }

  /** Add a pasted case to the queue. */
  createCase(body: CreateCaseRequest): Promise<CreateCaseResponse> {
    return this.request<CreateCaseResponse>("POST", "/v1/cases", body);
  }

  caseDetail(id: string): Promise<CaseDetailResponse> {
    return this.request<CaseDetailResponse>("GET", `/v1/cases/${encodeURIComponent(id)}`);
  }

  /** Start a background run; poll job() until it finishes. */
  runCase(id: string): Promise<RunCaseResponse> {
    return this.request<RunCaseResponse>("POST", `/v1/cases/${encodeURIComponent(id)}/run`);
  }

  job(id: string): Promise<GetJobResponse> {
    return this.request<GetJobResponse>("GET", `/v1/jobs/${encodeURIComponent(id)}`);
  }

  /** Approve (the action runs) or override (it never runs) the case's newest evaluation. */
  decide(caseId: string, body: DecisionRequest): Promise<DecisionResponse> {
    return this.request<DecisionResponse>(
      "POST",
      `/v1/cases/${encodeURIComponent(caseId)}/decision`,
      body,
    );
  }

  listEvaluations(limit = 50, offset = 0): Promise<ListEvaluationsResponse> {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return this.request<ListEvaluationsResponse>("GET", `/v1/evaluations?${qs.toString()}`);
  }

  getEvaluation(id: string): Promise<GetEvaluationResponse> {
    return this.request<GetEvaluationResponse>("GET", `/v1/evaluations/${encodeURIComponent(id)}`);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, init);
    } catch (err) {
      const reason = err instanceof Error && err.message ? ` (${err.message})` : "";
      throw new CheckerApiError(
        `Could not reach the grader server at ${this.baseUrl}${reason}. Check the URL in Settings and that the server is running.`,
        0,
        "network",
      );
    }

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (res.ok) {
          throw new CheckerApiError(
            `The server at ${this.baseUrl} returned a non-JSON response for ${path}.`,
            res.status,
            "parse",
          );
        }
        parsed = { error: text.slice(0, 200) };
      }
    }
    if (!res.ok) {
      throw new CheckerApiError(
        describeHttpError(res.status, parsed),
        res.status,
        "http",
        (parsed as Partial<ApiError> | null)?.detail,
      );
    }
    return parsed as T;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof CheckerApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
