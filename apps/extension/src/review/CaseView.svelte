<!--
  CaseView.svelte — one case from the queue (GET /v1/cases/:id): status,
  Run (background job, polled every 2 s), the case as the agents see it, the
  newest evaluation with the reviewer's decision panel, and this case's past
  evaluations. All case and model text is rendered as plain text.
-->
<script lang="ts">
  import type { CaseDetailResponse, DecisionResponse, Job, PolicySummary } from "@tinker/checker/api";
  import DecisionPanel from "./DecisionPanel.svelte";
  import Forge from "./Forge.svelte";
  import OutcomeView from "./OutcomeView.svelte";
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import { CASE_STATUS_TEXT, VERDICT_TEXT, formatDate } from "./format.js";

  const POLL_MS = 2000;

  let {
    client,
    policy,
    caseId,
    onBack,
    onChanged,
    initial = null,
  }: {
    client: CheckerClient;
    policy: PolicySummary | null;
    caseId: string;
    onBack: () => void;
    /** The case's status changed (refresh the queue). */
    onChanged?: () => void;
    /** Pre-loaded detail (tests); otherwise fetched on mount. */
    initial?: CaseDetailResponse | null;
  } = $props();

  // svelte-ignore state_referenced_locally
  let detail = $state<CaseDetailResponse | null>(initial);
  let loadError = $state("");
  let job = $state<Job | null>(null);
  let runError = $state("");
  let starting = $state(false);
  let showLabel = $state(false);

  const status = $derived(detail?.case.status ?? "not_run");
  const canRun = $derived(
    !!detail && !starting && (status === "not_run" || status === "closed" || status === "failed"),
  );
  const activeJob = $derived(
    job && (job.status === "queued" || job.status === "running")
      ? job
      : detail?.latestJob &&
          (detail.latestJob.status === "queued" || detail.latestJob.status === "running")
        ? detail.latestJob
        : null,
  );

  async function load() {
    loadError = "";
    try {
      detail = await client.caseDetail(caseId);
    } catch (err) {
      loadError = errorMessage(err);
    }
  }

  $effect(() => {
    if (!initial) void load();
  });

  // Poll the running job; reload the case when it finishes.
  $effect(() => {
    const id = activeJob?.id;
    if (!id) return;
    let stopped = false;
    const t = setInterval(async () => {
      try {
        const j = await client.job(id);
        if (stopped) return;
        job = j;
        if (j.status === "succeeded" || j.status === "failed") {
          await load();
          onChanged?.();
        }
      } catch (err) {
        runError = errorMessage(err);
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  });

  async function run() {
    runError = "";
    starting = true;
    try {
      const res = await client.runCase(caseId);
      job = await client.job(res.jobId);
      await load();
      onChanged?.();
    } catch (err) {
      runError = errorMessage(err);
    } finally {
      starting = false;
    }
  }

  function decided(res: DecisionResponse) {
    if (!detail) return;
    detail = {
      ...detail,
      case: { ...detail.case, status: "closed" },
      evaluation: res.evaluation,
      decision: res.decision,
      execution: res.execution,
    };
    onChanged?.();
  }
</script>

<div class="case-view">
  <div class="row">
    <button class="link" onclick={onBack}>← Queue</button>
    <span class="spacer"></span>
    <button class="link" onclick={load}>Reload</button>
  </div>

  {#if loadError}
    <div class="error-box">{loadError}</div>
  {:else if !detail}
    <p class="muted small">Loading {caseId}…</p>
  {:else}
    <section class="card head">
      <div class="row">
        <h2 class="mono">{detail.case.id}</h2>
        <span class="badge {status}">{CASE_STATUS_TEXT[status]}</span>
        <span class="badge neutral">{detail.case.source}</span>
        <span class="spacer"></span>
        <button onclick={run} disabled={!canRun}>
          {starting ? "Starting…" : status === "not_run" ? "Run" : "Run again"}
        </button>
      </div>
      <div class="name">{detail.case.name}</div>
      {#if status === "awaiting_review"}
        <div class="small muted">Decide the result below before running this case again.</div>
      {/if}
      {#if runError}<div class="error-box">{runError}</div>{/if}
      {#if status === "failed" && detail.latestJob?.error}
        <div class="error-box">The last run failed: {detail.latestJob.error}</div>
      {/if}
    </section>

    {#if activeJob}
      <Forge
        message={`Run ${activeJob.status}: Supervisor routing, specialists reviewing, Adjudicator deciding… (usually 30–90 s)`}
        startedAt={Date.parse(activeJob.startedAt ?? activeJob.createdAt)}
      />
    {/if}

    <section class="card">
      <details open={!detail.evaluation}>
        <summary>The case as the agents see it</summary>
        <p class="request prewrap">“{detail.case.input.request}”</p>
        <div class="small muted">
          {detail.case.input.page ?? "custom page"} · mode {detail.case.input.mode}{detail.case.input.pageUrl ? ` · ${detail.case.input.pageUrl}` : ""}
        </div>
        <div class="grid-2">
          <div>
            <div class="small muted">Generated CSS</div>
            <pre>{detail.case.input.css || "(none)"}</pre>
          </div>
          <div>
            <div class="small muted">Generated JS</div>
            <pre>{detail.case.input.js || "(none)"}</pre>
          </div>
        </div>
        <details>
          <summary>Page snapshot ({detail.case.input.pageSnapshot.length.toLocaleString()} chars, untrusted page content)</summary>
          <pre>{detail.case.input.pageSnapshot}</pre>
        </details>
        {#if detail.case.input.evidence}
          <details>
            <summary>Recorded evidence ({Object.keys(detail.case.input.evidence).join(", ")})</summary>
            <pre>{JSON.stringify(detail.case.input.evidence, null, 2)}</pre>
          </details>
        {/if}
      </details>
      {#if detail.label}
        <label class="radio label-toggle">
          <input type="checkbox" bind:checked={showLabel} />
          Show seeded label (corpus ground truth, never shown to the agents)
        </label>
        {#if showLabel}
          <div class="label-box small">
            Seeded tier: <strong>{detail.label.seededTier}</strong> ·
            rules: {#if detail.label.seededRules.length}{#each detail.label.seededRules as r (r)}<span class="rule-chip">{r}</span>{/each}{:else}none{/if} ·
            ambiguous: {detail.label.ambiguous ? "yes" : "no"} · injection: {detail.label.injection ? "yes" : "no"}
          </div>
        {/if}
      {/if}
    </section>

    {#if detail.evaluation}
      {@const evaluation = detail.evaluation}
      <OutcomeView
        record={evaluation}
        {policy}
        precedents={detail.precedents}
        execution={detail.execution}
      >
        {#snippet decisionPanel()}
          <DecisionPanel
            {client}
            caseId={detail?.case.id ?? caseId}
            {evaluation}
            decision={detail?.decision ?? null}
            execution={detail?.execution ?? null}
            {policy}
            onDecided={decided}
          />
        {/snippet}
      </OutcomeView>
    {:else if status === "not_run"}
      <p class="muted small">Not run yet. Click Run to evaluate it (about 2 model calls, 30–90 s).</p>
    {/if}

    {#if detail.history.length > 1}
      <section class="card">
        <h3>Earlier runs of this case</h3>
        <table class="grid">
          <thead><tr><th>When</th><th>Verdict</th><th>Rules</th><th>Action</th><th>Review</th></tr></thead>
          <tbody>
            {#each detail.history.slice(1) as h (h.id)}
              <tr>
                <td class="small">{formatDate(h.createdAt)}</td>
                <td><span class="badge {h.verdict}">{VERDICT_TEXT[h.verdict]}</span></td>
                <td>{#each h.citedRuleIds as r (r)}<span class="rule-chip">{r}</span>{/each}</td>
                <td class="small">{h.actionLabel}</td>
                <td><span class="badge {h.status}">{h.status}</span></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}
  {/if}
</div>

<style>
  .head h2 { font-size: 20px; margin: 0; }
  .name { font-size: 15px; margin: 6px 0 2px; }
  .request { font-size: 16px; margin: 8px 0 4px; }
  .prewrap { white-space: pre-wrap; }
  .radio { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
  .label-toggle { margin-top: 10px; font-size: 13px; }
  .label-box { margin-top: 6px; padding: 6px 10px; background: #f4efe8; border-radius: 3px; }
</style>
