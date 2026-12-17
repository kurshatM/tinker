// Browser-safe policy parser and helpers. Policy text is supplied by the
// caller; filesystem access belongs only in policy.ts.

import type { PolicyRule, PolicySummary, PolicyTier, TierId } from "../api.js";

export type Policy = PolicySummary;

const TIER_IDS: readonly TierId[] = ["T1", "T2", "T3", "T4"];

export function parsePolicy(markdown: string): Policy {
  const versionMatch = /\*\*Version\s+([\d.]+)\s+·\s+effective\s+([\d-]+)\*\*/.exec(markdown);
  if (!versionMatch)
    throw new Error("policy.md: could not find the '**Version X · effective Y**' line");
  const version = versionMatch[1] as string;
  const effective = versionMatch[2] as string;

  const tiers: PolicyTier[] = [];
  for (const line of markdown.split("\n")) {
    const m = /^\|\s*(T[1-4])\s*\|(.+)\|\s*$/.exec(line.trim());
    if (!m) continue;
    const cells = (m[2] as string).split("|").map((c) => c.trim());
    if (cells.length < 4) continue;
    tiers.push({
      id: m[1] as TierId,
      name: cells[0] as string,
      evidenceNeeded: cells[1] as string,
      defaultAction: cells[2] as string,
      requiresReviewerApproval: cells[3] as string,
    });
  }

  const rules: PolicyRule[] = [];
  const ruleRe = /^\*\*(R([1-4])\.\d+)\s+·\s+(.+?)\.\*\*\s+(.+)$/gm;
  for (let m = ruleRe.exec(markdown); m; m = ruleRe.exec(markdown)) {
    rules.push({
      id: m[1] as string,
      tier: `T${m[2]}` as TierId,
      title: (m[3] as string).trim(),
      text: (m[4] as string).trim(),
    });
  }

  const applied = /##\s+How the rules are applied\s*\n([\s\S]*?)(?:\n---|\n##\s|$)/.exec(markdown);
  const applicationRules: string[] = [];
  if (applied) {
    for (const line of (applied[1] as string).split("\n")) {
      const m = /^\d+\.\s+(.+)$/.exec(line.trim());
      if (m) applicationRules.push((m[1] as string).trim());
    }
  }

  const ids = new Set(rules.map((r) => r.id));
  if (ids.size !== rules.length) throw new Error("policy.md: duplicate rule IDs");
  for (const t of TIER_IDS) {
    if (!tiers.some((x) => x.id === t))
      throw new Error(`policy.md: tier ${t} missing from the tier table`);
    if (!rules.some((r) => r.tier === t))
      throw new Error(`policy.md: no rules found for tier ${t}`);
  }
  if (applicationRules.length === 0) {
    throw new Error("policy.md: 'How the rules are applied' list not found");
  }
  return { version, effective, tiers, rules, applicationRules };
}

export function rulesForTier(policy: Policy, tier: TierId): PolicyRule[] {
  return policy.rules.filter((r) => r.tier === tier);
}

export function getRule(policy: Policy, id: string): PolicyRule {
  const rule = policy.rules.find((r) => r.id === id);
  if (!rule) throw new Error(`Unknown rule ${id} (not in policy ${policy.version})`);
  return rule;
}

export function getTier(policy: Policy, id: TierId): PolicyTier {
  const tier = policy.tiers.find((t) => t.id === id);
  if (!tier) throw new Error(`Unknown tier ${id}`);
  return tier;
}

export function formatRule(rule: PolicyRule): string {
  return `${rule.id} · ${rule.title}. ${rule.text}`;
}

export function tierRank(tier: TierId): number {
  return Number(tier.slice(1));
}
