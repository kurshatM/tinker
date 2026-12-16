// The tool catalogue and the permission boundary: write tools belong to the
// Action agent only, and no module in this package (where every agent that
// reads case content lives) can reach a write tool's implementation.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOOLS } from "./catalog.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [p] : [];
  });
}

describe("tool catalogue", () => {
  it("has at least six tools, at least one of them a write tool, with unique names", () => {
    expect(TOOLS.length).toBeGreaterThanOrEqual(6);
    expect(TOOLS.some((t) => t.access === "write")).toBe(true);
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
  });

  it("every evidence-producing tool name in api.ts is catalogued as a read tool", () => {
    const api = readFileSync(join(SRC, "api.ts"), "utf8");
    const block = /export type ToolName =([^;]+);/.exec(api)?.[1] ?? "";
    const names = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(5);
    for (const n of names) expect(TOOLS.find((t) => t.name === n)?.access, n).toBe("read");
  });

  it("only the Action agent holds write tools; agents that read the page or the code hold read tools only", () => {
    for (const t of TOOLS.filter((x) => x.access === "write"))
      expect(t.agent, t.name).toBe("action");
    for (const agent of ["page_inspector", "code_auditor"] as const) {
      expect(TOOLS.filter((t) => t.agent === agent).every((t) => t.access === "read")).toBe(true);
    }
  });

  it("no checker module imports the server, where the write tools are implemented", () => {
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, "utf8");
      const imports = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1] ?? "");
      for (const spec of imports) {
        expect(spec, `${file} imports ${spec}`).not.toMatch(
          /apps\/server|@tinker\/server|sim-executor|precedent-service/,
        );
      }
    }
  });
});
