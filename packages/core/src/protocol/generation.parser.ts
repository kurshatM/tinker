// Parses the response of the generation system prompt:
//   <CSS>…</CSS>
//   <JS>…</JS>

import { extractTag } from "./parser.js";
import { ProtocolTag } from "./tags.js";
import type { GenerationPayload, ParseResult } from "./types.js";

export function parseGeneration(text: string): ParseResult<GenerationPayload> {
  const css = extractTag(text, ProtocolTag.Css) ?? "";
  const js = extractTag(text, ProtocolTag.Js) ?? "";

  // v1 errors out when both tags are empty; matches the prompt contract that
  // an empty <CSS></CSS> is allowed but BOTH being empty means the model
  // produced nothing usable.
  if (!css.trim() && !js.trim()) {
    return { kind: "parse-error", reason: "empty-payload", raw: text };
  }

  return { css, js };
}
