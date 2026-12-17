import type { CaseInput } from "@tinker/checker/api";
import type { StorageArea } from "@tinker/core";
import { CheckerApiError, CheckerClient, errorMessage } from "../review/api-client.js";
import { readServerToken, readServerUrl } from "../review/runtime.js";

export async function submitLiveCaseForReview(
  input: CaseInput,
  storage: StorageArea,
): Promise<{ caseId: string; runWarning?: string }> {
  const [baseUrl, token] = await Promise.all([
    readServerUrl(storage),
    readServerToken(storage),
  ]);
  if (!baseUrl) {
    throw new Error("Set the grader server URL in extension Options to use the reviewer queue.");
  }
  if (!token) {
    throw new Error(
      "Set the grader server access token in extension Options to use the reviewer queue.",
    );
  }

  const client = new CheckerClient(baseUrl, { token });
  const { caseId: ignoredCaseId, ...caseInput } = input;
  void ignoredCaseId;
  const created = await client.createCase({ case: caseInput });
  try {
    await client.runCase(created.id);
  } catch (err) {
    if (err instanceof CheckerApiError && err.status === 409) {
      try {
        const current = await client.caseDetail(created.id);
        if (current.case.status === "running" || current.case.status === "awaiting_review") {
          return { caseId: created.id };
        }
      } catch (detailError) {
        return {
          caseId: created.id,
          runWarning: `The case was saved, but its run status could not be verified: ${errorMessage(detailError)}`,
        };
      }
    }
    return {
      caseId: created.id,
      runWarning: `The case was saved, but the server run could not be started: ${errorMessage(err)}`,
    };
  }
  return { caseId: created.id };
}
