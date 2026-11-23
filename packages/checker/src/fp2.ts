// Locates the FP2 materials (fp2/policy.md, fp2/corpus.jsonl). They live at
// the repo root; $FP2_DIR overrides that (the Docker image sets it).

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

let resolvedDir: string | null = null;

function findUp(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, "fp2", "policy.md");
    if (existsSync(candidate)) return join(dir, "fp2");
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function fp2Dir(): string {
  if (resolvedDir) return resolvedDir;
  const fromEnv = process.env.FP2_DIR;
  if (fromEnv) {
    if (!existsSync(join(fromEnv, "policy.md"))) {
      throw new Error(`FP2_DIR=${fromEnv} does not contain policy.md`);
    }
    resolvedDir = fromEnv;
    return resolvedDir;
  }
  let here: string | null = null;
  try {
    here = dirname(fileURLToPath(import.meta.url));
  } catch {
    here = null;
  }
  const found = (here && findUp(here)) || findUp(process.cwd());
  if (!found) {
    throw new Error(
      "Could not find fp2/policy.md. Run from inside the repo or set FP2_DIR to the folder holding policy.md and corpus.jsonl.",
    );
  }
  resolvedDir = found;
  return resolvedDir;
}

export function fp2Path(file: string): string {
  return join(fp2Dir(), file);
}
