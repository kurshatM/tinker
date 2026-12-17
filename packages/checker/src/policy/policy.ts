// Node-only policy file loader. Agents use the browser-safe parser/helpers in
// model.ts; browser callers supply the same policy text as a bundled resource.

import { readFileSync } from "node:fs";
import { fp2Path } from "../fp2.js";
import { parsePolicy } from "./model.js";
import type { Policy } from "./model.js";

export { formatRule, getRule, getTier, parsePolicy, rulesForTier, tierRank } from "./model.js";
export type { Policy } from "./model.js";

let cached: Policy | null = null;

/** Loads fp2/policy.md (or $FP2_DIR/policy.md) once per process. */
export function loadPolicy(path: string = fp2Path("policy.md")): Policy {
  if (cached && path === fp2Path("policy.md")) return cached;
  const policy = parsePolicy(readFileSync(path, "utf8"));
  if (path === fp2Path("policy.md")) cached = policy;
  return policy;
}
