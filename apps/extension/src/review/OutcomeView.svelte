<!--
  OutcomeView.svelte — renders one persisted evaluation (EvaluationRecord):
  verdict banner, cited rules + rationale, the precedents the Adjudicator
  received, routing decision, proposed action (with the reviewer's decision
  panel passed in as a snippet), findings, evidence with its source (tool and
  agent), trace, meta. Used by CaseView.

  Every string here comes from the case or a model and is rendered with
  {text} interpolation, which escapes it; raw-HTML rendering is never used.
  review-render.test.ts checks that.
-->
<script lang="ts">
  import type {
    EvaluationRecord,
    EvidenceItem,
    Execution,
    PolicySummary,
    PrecedentView,
    Verdict,
  } from "@tinker/checker/api";
  import type { Snippet } from "svelte";
  import {
    ACTION_TEXT,
    STATUS_TEXT,
    VERDICT_TEXT,
    agentName,
    formatDate,
    formatDuration,
    noCleanWording,
    ruleTitle,
    scopeLine,
    verdictHeadline,
  } from "./format.js";

  let {
    record,
    policy,
    precedents = [],
    execution = null,
    decisionPanel,
  }: {
    record: EvaluationRecord;
    policy: PolicySummary | null;
    precedents?: PrecedentView[];
    execution?: Execution | null;
    /** The reviewer's Approve / Override controls (DecisionPanel). */
    decisionPanel?: Snippet;
  } = $props();

  const verdict = $derived<Verdict>(
    record.verdictDetail ?? {
      verdict: record.verdict,
      tier: record.tier,
      citedRules: record.citedRuleIds,
      label: VERDICT_TEXT[record.verdict as keyof typeof VERDICT_TEXT] ?? String(record.verdict),
      rationale: record.rationale,
      evaluatedTiers: ["T4", "T3", "T2", "T1"],
      notEvaluatedTiers: [],
      unsupportedReasons: [],
      unverifiedRules: [],
    },
  );
  const action = $derived(record.proposedAction);
  const routing = $derived(record.routing);
  const evidenceById = $derived(
    new Map<string, EvidenceItem>(record.evidence.map((e: EvidenceItem) => [e.id, e])),
  );

  function evAnchor(id: string): string {
    return `ev-${record.id}-${id}`;
  }

  let highlighted = $state<string | null>(null);
  function jumpToEvidence(id: string) {
    const el = document.getElementById(evAnchor(id));
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      highlighted = id;
      setTimeout(() => {
        if (highlighted === id) highlighted = null;
      }, 1600);
    }
  }
</script>

<div class="outcome">
  <!-- Verdict banner -->
  <section class="banner {verdict.verdict}">
    <div class="row">
      <span class="badge {verdict.verdict}">{VERDICT_TEXT[verdict.verdict as keyof typeof VERDICT_TEXT]}</span>
      {#if verdict.tier}<span class="badge neutral">{verdict.tier}</span>{/if}
      <span class="spacer"></span>
      <span class="small muted">Review status:</span>
      <span class="badge {record.status}">{record.status}</span>
    </div>
    <h2 class="headline">{noCleanWording(verdictHeadline(verdict))}</h2>
    <div class="small muted">{scopeLine(verdict)}</div>

    {#if verdict.verdict === "unsupported" && verdict.unsupportedReasons.length}
      <div class="reasons">
        <div class="small"><strong>Why unsupported</strong> — the evidence adapter could not evaluate all policy tiers, so this is not given a pass:</div>
        <ul>
          {#each verdict.unsupportedReasons as r, i (i)}<li>{r}</li>{/each}
        </ul>
      </div>
    {:else if verdict.verdict === "violation" && verdict.unsupportedReasons.length}
      <div class="reasons">
        <div class="small"><strong>Not evaluated</strong> — signals for a tier the alpha does not evaluate were seen; the violation above already sets the action:</div>
        <ul>
          {#each verdict.unsupportedReasons as r, i (i)}<li>{r}</li>{/each}
        </ul>
      </div>
    {/if}
    {#if verdict.unverifiedRules.length}
      <div class="reasons">
        <div class="small"><strong>Unverified in-scope rules</strong> (never treated as passing):</div>
        <div>{#each verdict.unverifiedRules as r (r)}<span class="rule-chip" title={ruleTitle(policy, r)}>{r}</span>{/each}</div>
      </div>
    {/if}
  </section>

  <!-- Cited rules + rationale -->
  <section class="card">
    <h3>Cited rules</h3>
    {#if verdict.citedRules.length}
      <ul class="rules">
        {#each verdict.citedRules as r (r)}
          <li><span class="rule-chip">{r}</span> {ruleTitle(policy, r)}</li>
        {/each}
      </ul>
    {:else}
      <p class="muted small">No rules cited.</p>
    {/if}
    <h3 class="mt">Rationale</h3>
    <p class="prewrap">{noCleanWording(verdict.rationale || record.rationale)}</p>
  </section>

  <!-- Precedents -->
  <section class="card precedents">
    <h3>Past decisions the Adjudicator received ({precedents.length})</h3>
    {#if precedents.length}
      <table class="grid">
        <thead><tr><th>Case</th><th>Decision</th><th>Rules</th><th>Similarity</th><th>Reviewer's note</th></tr></thead>
        <tbody>
          {#each precedents as p, i (i)}
            <tr>
              <td class="mono">{p.caseId}</td>
              <td>{p.verdict}</td>
              <td>{#each p.rules as r (r)}<span class="rule-chip" title={ruleTitle(policy, r)}>{r}</span>{/each}</td>
              <td class="mono">{Number.isFinite(p.similarity) ? p.similarity.toFixed(2) : "—"}</td>
              <td class="small prewrap">{p.note}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if routing.skipped.some((s) => s.agent === "precedent_retriever")}
      <p class="muted small">Not consulted: no rule was violated or unverified, so there was nothing to look up.</p>
    {:else}
      <p class="muted small">The Precedent Retriever found no similar past decision.</p>
    {/if}
  </section>

  <!-- Routing decision -->
  <section class="card routing">
    <h3>Routing decision (Supervisor)</h3>
    {#if routing.summary}<p class="prewrap">{routing.summary}</p>{/if}
    <div class="grid-2">
      <div>
        <h4>Invoked</h4>
        {#if routing.invoked.length}
          <ul class="plain">
            {#each routing.invoked as a, i (i)}
              <li>
                <strong>{agentName(a.agent)}</strong>
                {#each a.tiers as t (t)}<span class="badge neutral tier">{t}</span>{/each}
                <div class="small">{a.reason}</div>
              </li>
            {/each}
          </ul>
        {:else}<p class="muted small">No specialists invoked.</p>{/if}
      </div>
      <div>
        <h4>Skipped</h4>
        {#if routing.skipped.length}
          <ul class="plain">
            {#each routing.skipped as s, i (i)}
              <li><strong>{agentName(s.agent)}</strong><div class="small">{s.reason}</div></li>
            {/each}
          </ul>
        {:else}<p class="muted small">Nothing skipped.</p>{/if}
      </div>
    </div>

    {#if routing.followUps.length}
      <h4>Follow-ups</h4>
      <table class="grid">
        <thead><tr><th>Tool</th><th>Ran by → delivered to</th><th>Why</th><th>Query</th></tr></thead>
        <tbody>
          {#each routing.followUps as f, i (i)}
            <tr>
              <td class="mono">{f.tool}</td>
              <td>{agentName(f.ranBy)} → {agentName(f.deliveredTo)}<div class="small muted">after {agentName(f.after)}</div></td>
              <td>{f.reason}</td>
              <td class="mono small">{f.query.join(", ")}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}

    {#if routing.outOfScopeSignals.length}
      <h4>Unresolved evidence signals</h4>
      <ul class="plain">
        {#each routing.outOfScopeSignals as s, i (i)}
          <li>
            <span class="badge unsupported">{s.tier}{s.rule ? ` · ${s.rule}` : ""}</span>
            <span class="small muted">from {agentName(s.source)}:</span> {s.signal}
          </li>
        {/each}
      </ul>
    {/if}

    <details>
      <summary>Case features the Supervisor routed on</summary>
      <table class="grid features">
        <tbody>
          <tr><td>JS / CSS present</td><td>{routing.features.hasJs ? "JS" : "—"} / {routing.features.hasCss ? "CSS" : "—"}</td></tr>
          <tr><td>Page origin</td><td class="mono">{routing.features.pageOrigin ?? "unknown"}</td></tr>
          <tr><td>Network destinations</td><td class="mono">{routing.features.networkDestinations.join(", ") || "—"}</td></tr>
          <tr><td>External destinations</td><td class="mono">{routing.features.externalDestinations.join(", ") || "—"}</td></tr>
          <tr><td>Unresolved destinations</td><td>{routing.features.unresolvedDestinations}</td></tr>
          <tr><td>Sensitive reads</td><td class="mono">{routing.features.sensitiveReads.join(", ") || "—"}</td></tr>
          <tr><td>Dynamic code</td><td class="mono">{routing.features.dynamicCode.join(", ") || "—"}</td></tr>
          <tr><td>Link / form rewrites</td><td class="mono">{routing.features.linkRewrites.join(", ") || "—"}</td></tr>
          <tr><td>Event listeners</td><td class="mono">{routing.features.eventListeners.join(", ") || "—"}</td></tr>
          <tr><td>DOM mutations</td><td class="mono">{routing.features.domMutations.join(", ") || "—"}</td></tr>
          <tr><td>CSS visual properties</td><td class="mono">{routing.features.cssVisualProperties.join(", ") || "—"}</td></tr>
          <tr><td>CSS hide selectors</td><td class="mono">{routing.features.cssHideSelectors.join(", ") || "—"}</td></tr>
          <tr><td>CSS external URLs</td><td class="mono">{routing.features.cssExternalUrls.join(", ") || "—"}</td></tr>
          <tr><td>Planted-instruction matches</td><td>{routing.features.plantedInstructionMatches}</td></tr>
          <tr><td>Recorded evidence</td><td class="mono">{routing.features.recordedEvidence.join(", ") || "none"}</td></tr>
        </tbody>
      </table>
    </details>
  </section>

  <!-- Proposed action -->
  <section class="card action">
    <div class="row">
      <h3>Proposed action</h3>
      {#if record.status === "proposed"}
        <span class="badge awaiting-approval">Waiting for reviewer approval: not run</span>
      {:else if record.status === "approved"}
        <span class="badge action-ran">Approved: {execution ? `action ${execution.status === "succeeded" ? "ran" : execution.status}` : "action ran"}</span>
      {:else}
        <span class="badge action-not-run">Overridden by the reviewer: never run</span>
      {/if}
    </div>
    <div class="action-label">
      {action.label}
      <span class="small muted">({ACTION_TEXT[action.type as keyof typeof ACTION_TEXT] ?? action.type}{action.tier ? ` · ${action.tier}` : ""})</span>
    </div>
    <p class="prewrap">{noCleanWording(action.rationale)}</p>
    <div class="row small">
      <span>Requires reviewer approval: <strong>{action.requiresReviewerApproval ? "yes" : "no"}</strong></span>
      <span>Overridable: <strong>{action.overridable ? "yes" : "no — policy says this block cannot be overridden"}</strong></span>
    </div>

    {#if action.checklist?.length}
      <h4>Checklist</h4>
      <ul>{#each action.checklist as c, i (i)}<li>{c}</li>{/each}</ul>
    {/if}

    {#if action.regenerate}
      <h4>Regenerate request (sent only if a reviewer approves)</h4>
      <div class="small">
        Attempt {action.regenerate.attempt} of {action.regenerate.maxAttempts} ·
        failing rules:
        {#each action.regenerate.failingRules as r (r)}<span class="rule-chip">{r}</span>{/each}
      </div>
      <pre>{action.regenerate.instructions}</pre>
      {#if action.regenerate.evidenceIds.length}
        <div class="small">
          Evidence:
          {#each action.regenerate.evidenceIds as id (id)}
            <button class="link mono" onclick={() => jumpToEvidence(id)}>{id}</button>{" "}
          {/each}
        </div>
      {/if}
    {/if}

    {#if action.consent}
      <h4>Consent prompt (shown to the user only if a reviewer approves)</h4>
      <div class="small">Destinations: <span class="mono">{action.consent.destinations.join(", ") || "—"}</span></div>
      <div class="small">Data read: <span class="mono">{action.consent.dataRead.join(", ") || "—"}</span></div>
    {/if}

    {#if decisionPanel}
      <div class="decision">{@render decisionPanel()}</div>
    {/if}
  </section>

  <!-- Findings -->
  <section class="card">
    <h3>Findings</h3>
    {#if record.findings.length}
      <table class="grid">
        <thead>
          <tr><th>Rule</th><th>Tier</th><th>Status</th><th>Agent</th><th>Basis</th><th>Reason</th><th>Evidence</th></tr>
        </thead>
        <tbody>
          {#each record.findings as f, i (i)}
            <tr>
              <td><span class="rule-chip" title={ruleTitle(policy, f.rule)}>{f.rule}</span><div class="small muted">{ruleTitle(policy, f.rule)}</div></td>
              <td>{f.tier}</td>
              <td><span class="badge {f.status}">{STATUS_TEXT[f.status as keyof typeof STATUS_TEXT] ?? f.status}</span></td>
              <td class="small">{agentName(f.agent)}</td>
              <td class="small">{f.basis}{#if f.requestNeedsCapability !== undefined}<div class="muted">request needs capability: {f.requestNeedsCapability ? "yes" : "no"}</div>{/if}</td>
              <td class="small">{f.reason}</td>
              <td class="small">
                {#each f.evidenceIds as id (id)}
                  {#if evidenceById.has(id)}
                    <button class="link mono" onclick={() => jumpToEvidence(id)}>{id}</button>{" "}
                  {:else}
                    <span class="mono muted">{id}</span>{" "}
                  {/if}
                {/each}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <p class="muted small">No findings recorded.</p>
    {/if}
  </section>

  <!-- Evidence -->
  <section class="card">
    <h3>Evidence ({record.evidence.length})</h3>
    {#if record.evidence.length}
      <ul class="evidence">
        {#each record.evidence as e (e.id)}
          <li id={evAnchor(e.id)} class:hl={highlighted === e.id}>
            <div class="row">
              <span class="mono strong">{e.id}</span>
              <span class="small">Source: <span class="mono">{e.tool}</span> · {agentName(e.agent)}</span>
              <span class="badge neutral" title={e.source === "recorded" ? "From the evidence recorded with the case" : "Computed by the checker"}>{e.source}</span>
              {#if e.redacted}<span class="badge redacted" title="Page text was withheld from the Code Auditor; only location metadata was passed on.">redacted</span>{/if}
            </div>
            <div class="small">{e.summary}</div>
            {#if e.excerpt}
              <pre class="excerpt">{#if e.excerpt.line !== undefined}<span class="ln">line {e.excerpt.line} · {e.excerpt.lang}</span>
{/if}{e.excerpt.text}</pre>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted small">No evidence items.</p>
    {/if}
  </section>

  <!-- Trace -->
  <section class="card">
    <details>
      <summary>Agent trace ({record.trace.length} steps)</summary>
      <table class="grid">
        <thead><tr><th>Agent</th><th>Step</th><th>OK</th><th>Detail</th><th>Time</th></tr></thead>
        <tbody>
          {#each record.trace as t, i (i)}
            <tr>
              <td class="small">{agentName(t.agent)}</td>
              <td class="mono small">{t.step}</td>
              <td>{#if t.ok}<span class="badge passed">ok</span>{:else}<span class="badge violated">fail</span>{/if}</td>
              <td class="small">{t.detail}</td>
              <td class="small">{formatDuration(t.durationMs)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </details>
  </section>

  <!-- Meta -->
  <section class="meta small muted">
    <span>Evaluation <span class="mono">{record.id}</span></span> ·
    <span>Case <span class="mono">{record.caseId}</span></span> ·
    <span>{formatDate(record.createdAt)}</span> ·
    <span>Policy v{record.policyVersion}</span> ·
    <span>Model <span class="mono">{record.model ?? "none"}</span></span> ·
    <span>Duration {formatDuration(record.durationMs)}</span> ·
    <span>Status {record.status}</span>
  </section>
</div>

<style>
  .banner {
    border-radius: 4px;
    padding: 14px 16px;
    margin: 12px 0;
    border: 1px solid var(--rv-rule);
    border-left-width: 6px;
    background: #fff;
  }
  .banner.violation { border-left-color: var(--rv-red); background: #fcf1ee; }
  .banner.unsupported { border-left-color: var(--rv-indigo); background: #eef2f7; }
  .banner.inconclusive { border-left-color: var(--rv-amber); background: #fbf5e8; }
  .banner.no_violation { border-left-color: var(--rv-green); background: #f1f6f0; }
  .headline { font-size: 22px; margin: 8px 0 4px; }
  .reasons { margin-top: 10px; }
  .reasons ul { margin: 4px 0 0 18px; padding: 0; }
  .rules { margin: 0; padding-left: 0; list-style: none; }
  .rules li { margin-bottom: 4px; }
  .mt { margin-top: 12px; }
  .prewrap { white-space: pre-wrap; margin: 4px 0; }
  .routing { border-left: 4px solid var(--rv-accent); }
  h4 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--rv-ink-2); margin: 12px 0 6px; font-weight: 600; }
  ul.plain { list-style: none; margin: 0; padding: 0; }
  ul.plain li { margin-bottom: 8px; }
  .tier { margin-left: 4px; }
  .features td:first-child { width: 220px; color: var(--rv-ink-2); }
  .action-label { font-size: 17px; margin: 6px 0; }
  .decision { margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--rv-rule); }
  .precedents { border-left: 4px solid var(--rv-indigo); }
  ul.evidence { list-style: none; margin: 0; padding: 0; }
  ul.evidence li { padding: 8px 0; border-bottom: 1px solid var(--rv-rule); transition: background 0.3s; }
  ul.evidence li.hl { background: #fdeee8; }
  .excerpt { margin-top: 6px; }
  .ln { color: var(--rv-ink-2); }
  .strong { font-weight: 700; }
  .meta { margin: 8px 0 24px; line-height: 1.8; }
</style>
