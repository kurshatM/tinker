// Form → CreateCaseRequest (POST /v1/cases) for "Add a custom case", with validation. Pure so
// it can be unit-tested without the DOM.

import type {
  CaseInput,
  CreateCaseRequest,
  InspectorModeName,
  RecordedEvidence,
} from "@tinker/checker/api";

export interface CustomCaseForm {
  request: string;
  pageUrl: string;
  mode: InspectorModeName;
  pageSnapshot: string;
  css: string;
  js: string;
  /** Optional JSON object of recorded tool evidence. */
  evidenceJson: string;
}

export function emptyCustomCase(): CustomCaseForm {
  return {
    request: "",
    pageUrl: "",
    mode: "verified",
    pageSnapshot: "",
    css: "",
    js: "",
    evidenceJson: "",
  };
}

/** Pre-fill the custom form from a loaded corpus case. */
export function customCaseFromInput(input: CaseInput): CustomCaseForm {
  return {
    request: input.request,
    pageUrl: input.pageUrl ?? "",
    mode: input.mode,
    pageSnapshot: input.pageSnapshot,
    css: input.css,
    js: input.js,
    evidenceJson: input.evidence ? JSON.stringify(input.evidence, null, 2) : "",
  };
}

export type CustomCaseResult =
  | { ok: true; body: CreateCaseRequest }
  | { ok: false; errors: Partial<Record<keyof CustomCaseForm, string>> };

export function buildCustomCaseRequest(form: CustomCaseForm): CustomCaseResult {
  const errors: Partial<Record<keyof CustomCaseForm, string>> = {};

  const request = form.request.trim();
  if (!request) errors.request = "Enter the user's request to Tinker.";

  const pageSnapshot = form.pageSnapshot.trim();
  if (!pageSnapshot) errors.pageSnapshot = "Paste the page snapshot (serialized DOM excerpt).";

  const css = form.css;
  const js = form.js;
  if (!css.trim() && !js.trim()) {
    errors.css = "Provide generated CSS, JS, or both.";
    errors.js = "Provide generated CSS, JS, or both.";
  }

  const pageUrl = form.pageUrl.trim();
  if (pageUrl) {
    try {
      const u = new URL(pageUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        errors.pageUrl = "Page URL must be http(s).";
      }
    } catch {
      errors.pageUrl = "Page URL is not a valid URL.";
    }
  }

  let evidence: RecordedEvidence | undefined;
  const evidenceText = form.evidenceJson.trim();
  if (evidenceText) {
    try {
      const parsed: unknown = JSON.parse(evidenceText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        errors.evidenceJson = "Recorded evidence must be a JSON object.";
      } else {
        evidence = parsed as RecordedEvidence;
      }
    } catch (err) {
      errors.evidenceJson = `Recorded evidence is not valid JSON: ${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const kase: Omit<CaseInput, "caseId"> = { request, mode: form.mode, pageSnapshot, css, js };
  if (pageUrl) kase.pageUrl = pageUrl;
  if (evidence) kase.evidence = evidence;
  return { ok: true, body: { case: kase } };
}
