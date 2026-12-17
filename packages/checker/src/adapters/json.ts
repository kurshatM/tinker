import type { LlmJsonRequest, LlmJsonResult } from "../ports/IGraderLlm.js";

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("empty model response (possible refusal)");
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? (fenced[1] as string) : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model response");
  return JSON.parse(candidate.slice(start, end + 1));
}

export function parseJsonResponse<T>(
  req: LlmJsonRequest<T>,
  raw: string,
  started: number,
): LlmJsonResult<T> {
  let json: unknown;
  try {
    json = extractJson(raw);
  } catch (err) {
    return { ok: false, error: (err as Error).message, raw, durationMs: Date.now() - started };
  }
  const parsed = req.schema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      error: `model output failed schema validation: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
      raw,
      durationMs: Date.now() - started,
    };
  }
  return { ok: true, value: parsed.data, raw, durationMs: Date.now() - started };
}
