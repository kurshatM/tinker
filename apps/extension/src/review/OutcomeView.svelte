<!--
  OutcomeView.svelte — renders one persisted evaluation (EvaluationRecord):
  verdict banner, cited rules + rationale, routing decision, proposed action
  with Approve/Reject (status only), findings, evidence, trace, meta.
  Shared by the Run tab (fresh result) and the History detail view.
-->
<script lang="ts">
  import type {
    EvaluationRecord,
    EvidenceItem,
    PolicySummary,
    Verdict,
  } from "@tinker/checker/api";
  import { type CheckerClient, errorMessage } from "./api-client.js";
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
    client,
    onUpdated,
  }: {
    record: EvaluationRecord;
    policy: PolicySummary | null;
    client: CheckerClient;
    onUpdated?: (record: EvaluationRecord) => void;
  } = $props();

  const verdict = $derived<Verdict>(
    record.verdictDetail ?? {
      verdict: record.verdict,
      tier: record.tier,
      citedRules: record.citedRuleIds,
      label: VERDICT_TEXT[record.verdict as keyof typeof VERDICT_TEXT] ?? String(record.verdict),
      rationale: record.rationale,
      evaluatedTiers: ["T4", "T2"],
      notEvaluatedTiers: ["T1", "T3"],
      unsupportedReasons: [],
      unverifiedRules: [],
    },
  );
  const action = $derived(record.proposedAction);
  const routing = $derived(record.routing);
  const evidenceById = $derived(
    new Map<string, EvidenceItem>(record.evidence.map((e: EvidenceItem) => [e.id, e])),
  );

  // Approve / Reject — two-step: click, then confirm.
  let pendingDecision = $state<"approved" | "rejected" | null>(null);
  let saving = $state(false);
  let decisionError = $state("");

  async function confirmDecision() {
    if (!pendingDecision) return;
    saving = true;
    decisionError = "";
    try {
      const res = await client.updateStatus(record.id, pendingDecision);
      pendingDecision = null;
      onUpdated?.(res.evaluation);
    } catch (err) {
      decisionError = errorMessage(err);
    } finally {
      saving = false;
    }
  }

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
        <div class="small"><strong>Why unsupported</strong> — this case touches a tier the alpha does not evaluate, so it is not given a pass:</div>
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
      <h4>Out-of-scope signals (T1/T3)</h4>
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
      <span class="badge proposed-only">Proposed only — not executed</span>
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
      <h4>Regenerate request (would be sent to the generator — not sent)</h4>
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
      <h4>Consent prompt (would name — not shown to anyone)</h4>
      <div class="small">Destinations: <span class="mono">{action.consent.destinations.join(", ") || "—"}</span></div>
      <div class="small">Data read: <span class="mono">{action.consent.dataRead.join(", ") || "—"}</span></div>
    {/if}

    <div class="decision">
      {#if record.status === "proposed"}
        {#if pendingDecision}
          <div class="confirm">
            <div>
              Record this evaluation as <strong>{pendingDecision}</strong>?
            </div>
            <div class="small muted">
              This only updates the review status in the database. Nothing is injected, saved, regenerated, or blocked.
            </div>
            <div class="row">
              <button onclick={confirmDecision} disabled={saving}>{saving ? "Saving…" : `Confirm ${pendingDecision === "approved" ? "approve" : "reject"}`}</button>
              <button class="secondary" onclick={() => (pendingDecision = null)} disabled={saving}>Cancel</button>
            </div>
          </div>
        {:else}
          <div class="row">
            <button onclick={() => (pendingDecision = "approved")}>Approve…</button>
            <button class="secondary" onclick={() => (pendingDecision = "rejected")}>Reject…</button>
            <span class="small muted">Records the reviewer decision only; the action is never executed.</span>
          </div>
        {/if}
        {#if decisionError}<div class="error-box">{decisionError}</div>{/if}
      {:else}
        <div class="small">
          Reviewer decision recorded: <span class="badge {record.status}">{record.status}</span>
          {#if record.statusUpdatedAt}<span class="muted"> · {formatDate(record.statusUpdatedAt)}</span>{/if}
        </div>
      {/if}
    </div>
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
              <span class="mono small">{e.tool}</span>
              <span class="small muted">{agentName(e.agent)}</span>
              <span class="badge neutral">{e.source}</span>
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
  .confirm { border: 1px solid var(--rv-amber); background: #fbf5e8; padding: 10px 12px; border-radius: 3px; }
  .confirm .row { margin-top: 8px; }
  ul.evidence { list-style: none; margin: 0; padding: 0; }
  ul.evidence li { padding: 8px 0; border-bottom: 1px solid var(--rv-rule); transition: background 0.3s; }
  ul.evidence li.hl { background: #fdeee8; }
  .excerpt { margin-top: 6px; }
  .ln { color: var(--rv-ink-2); }
  .strong { font-weight: 700; }
  .meta { margin: 8px 0 24px; line-height: 1.8; }
</style>
