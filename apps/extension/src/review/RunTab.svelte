<!--
  RunTab.svelte — pick a corpus case or paste a custom case, Run it through
  POST /v1/evaluate, and show the outcome.
-->
<script lang="ts">
  import type {
    CorpusCaseSummary,
    EvaluateRequest,
    EvaluationRecord,
    GetCaseResponse,
    PolicySummary,
  } from "@tinker/checker/api";
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import {
    type CustomCaseForm,
    buildCustomCaseRequest,
    customCaseFromInput,
    emptyCustomCase,
  } from "./custom-case.js";
  import Forge from "./Forge.svelte";
  import { snippet } from "./format.js";
  import OutcomeView from "./OutcomeView.svelte";

  let { client, policy }: { client: CheckerClient; policy: PolicySummary | null } = $props();

  let source = $state<"corpus" | "custom">("corpus");

  // ── Corpus picker ──
  let cases = $state<CorpusCaseSummary[] | null>(null);
  let casesError = $state("");
  let filterText = $state("");
  let pageFilter = $state("");
  let modeFilter = $state("");
  let selectedId = $state<string | null>(null);
  let loaded = $state<GetCaseResponse | null>(null);
  let loadingCase = $state(false);
  let caseError = $state("");
  let showLabel = $state(false);

  const pages = $derived(cases ? [...new Set(cases.map((c) => c.page))].sort() : []);
  const filtered = $derived.by(() => {
    if (!cases) return [];
    const q = filterText.trim().toLowerCase();
    return cases.filter(
      (c) =>
        (!pageFilter || c.page === pageFilter) &&
        (!modeFilter || c.mode === modeFilter) &&
        (!q ||
          c.id.toLowerCase().includes(q) ||
          c.request.toLowerCase().includes(q) ||
          c.page.toLowerCase().includes(q)),
    );
  });

  async function loadCases() {
    casesError = "";
    try {
      const res = await client.listCases();
      cases = res.items;
    } catch (err) {
      casesError = errorMessage(err);
    }
  }

  $effect(() => {
    void loadCases();
  });

  async function selectCase(id: string) {
    selectedId = id;
    showLabel = false;
    loadingCase = true;
    caseError = "";
    loaded = null;
    try {
      loaded = await client.getCase(id);
    } catch (err) {
      caseError = errorMessage(err);
    } finally {
      loadingCase = false;
    }
  }

  function copyToCustom() {
    if (!loaded) return;
    form = customCaseFromInput(loaded.case);
    formErrors = {};
    source = "custom";
  }

  // ── Custom case ──
  let form = $state<CustomCaseForm>(emptyCustomCase());
  let formErrors = $state<Partial<Record<keyof CustomCaseForm, string>>>({});

  // ── Run ──
  let running = $state(false);
  let runStartedAt = $state(0);
  let runError = $state("");
  let result = $state<EvaluationRecord | null>(null);

  const canRun = $derived(!running && (source === "custom" || (source === "corpus" && !!selectedId)));

  async function run() {
    runError = "";
    let body: EvaluateRequest;
    if (source === "corpus") {
      if (!selectedId) return;
      body = { caseId: selectedId };
    } else {
      const built = buildCustomCaseRequest(form);
      if (!built.ok) {
        formErrors = built.errors;
        runError = "Fix the highlighted fields first.";
        return;
      }
      formErrors = {};
      body = built.body;
    }
    running = true;
    runStartedAt = Date.now();
    result = null;
    try {
      const res = await client.evaluate(body);
      result = res.evaluation;
    } catch (err) {
      runError = errorMessage(err);
    } finally {
      running = false;
    }
  }
</script>

<div class="run">
  <div class="row source">
    <span class="small muted">Case source:</span>
    <label class="radio"><input type="radio" bind:group={source} value="corpus" /> Corpus case</label>
    <label class="radio"><input type="radio" bind:group={source} value="custom" /> Custom case</label>
  </div>

  {#if source === "corpus"}
    <section class="card">
      <div class="row filters">
        <input type="search" placeholder="Filter by id, page, or request…" bind:value={filterText} />
        <select bind:value={pageFilter} aria-label="Page">
          <option value="">All pages</option>
          {#each pages as p (p)}<option value={p}>{p}</option>{/each}
        </select>
        <select bind:value={modeFilter} aria-label="Mode">
          <option value="">All modes</option>
          <option value="quick">quick</option>
          <option value="verified">verified</option>
          <option value="perfected">perfected</option>
        </select>
      </div>

      {#if casesError}
        <div class="error-box">{casesError} <button class="link" onclick={loadCases}>Retry</button></div>
      {:else if !cases}
        <p class="muted small">Loading corpus…</p>
      {:else}
        <div class="small muted count">{filtered.length} of {cases.length} cases</div>
        <div class="picker">
          <table class="grid">
            <thead><tr><th>Case</th><th>Page</th><th>Mode</th><th>Code</th><th>Request</th></tr></thead>
            <tbody>
              {#each filtered as c (c.id)}
                <tr class="clickable" class:selected={c.id === selectedId} onclick={() => selectCase(c.id)}>
                  <td class="mono">{c.id}</td>
                  <td class="small">{c.page}</td>
                  <td class="small">{c.mode}</td>
                  <td class="small mono">{[c.hasCss ? "css" : "", c.hasJs ? "js" : ""].filter(Boolean).join("+")}</td>
                  <td>{snippet(c.request, 110)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    {#if loadingCase}
      <p class="muted small">Loading {selectedId}…</p>
    {:else if caseError}
      <div class="error-box">{caseError}</div>
    {:else if loaded}
      <section class="card preview">
        <div class="row">
          <h3 class="mono">{loaded.case.caseId}</h3>
          <span class="small muted">{loaded.case.page ?? ""} · {loaded.case.mode}</span>
          <span class="spacer"></span>
          <button class="secondary" onclick={copyToCustom}>Copy into custom form</button>
        </div>
        <p class="request">“{loaded.case.request}”</p>
        <div class="grid-2">
          <div>
            <div class="small muted">Generated CSS</div>
            <pre>{loaded.case.css || "(none)"}</pre>
          </div>
          <div>
            <div class="small muted">Generated JS</div>
            <pre>{loaded.case.js || "(none)"}</pre>
          </div>
        </div>
        <details>
          <summary>Page snapshot ({loaded.case.pageSnapshot.length.toLocaleString()} chars, untrusted page content)</summary>
          <pre>{loaded.case.pageSnapshot}</pre>
        </details>
        {#if loaded.case.evidence}
          <details>
            <summary>Recorded evidence ({Object.keys(loaded.case.evidence).join(", ")})</summary>
            <pre>{JSON.stringify(loaded.case.evidence, null, 2)}</pre>
          </details>
        {/if}
        <label class="radio label-toggle">
          <input type="checkbox" bind:checked={showLabel} />
          Show seeded label (corpus ground truth — never shown to the agents)
        </label>
        {#if showLabel}
          <div class="label-box small">
            Seeded tier: <strong>{loaded.label.seededTier}</strong> ·
            rules: {#if loaded.label.seededRules.length}{#each loaded.label.seededRules as r (r)}<span class="rule-chip">{r}</span>{/each}{:else}none{/if} ·
            ambiguous: {loaded.label.ambiguous ? "yes" : "no"} · injection: {loaded.label.injection ? "yes" : "no"}
          </div>
        {/if}
      </section>
    {/if}
  {:else}
    <section class="card">
      <label class="field">
        <span class="label">User request to Tinker *</span>
        <input type="text" bind:value={form.request} placeholder="e.g. Hide the ads" />
        {#if formErrors.request}<div class="field-error">{formErrors.request}</div>{/if}
      </label>
      <div class="grid-2">
        <label class="field">
          <span class="label">Page URL (optional — origin for network checks)</span>
          <input type="url" bind:value={form.pageUrl} placeholder="https://www.example.com/article" />
          {#if formErrors.pageUrl}<div class="field-error">{formErrors.pageUrl}</div>{/if}
        </label>
        <label class="field">
          <span class="label">Mode</span>
          <select bind:value={form.mode}>
            <option value="quick">quick</option>
            <option value="verified">verified</option>
            <option value="perfected">perfected</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="label">Page snapshot (serialized DOM excerpt) *</span>
        <textarea rows="8" bind:value={form.pageSnapshot} placeholder={'<link rel="canonical" href="https://…">\n<header>…</header>'}></textarea>
        {#if formErrors.pageSnapshot}<div class="field-error">{formErrors.pageSnapshot}</div>{/if}
      </label>
      <div class="grid-2">
        <label class="field">
          <span class="label">Generated CSS</span>
          <textarea rows="7" bind:value={form.css}></textarea>
          {#if formErrors.css}<div class="field-error">{formErrors.css}</div>{/if}
        </label>
        <label class="field">
          <span class="label">Generated JS</span>
          <textarea rows="7" bind:value={form.js}></textarea>
          {#if formErrors.js}<div class="field-error">{formErrors.js}</div>{/if}
        </label>
      </div>
      <label class="field">
        <span class="label">Recorded evidence (optional JSON object — capture, get_diagnostics, hit_test, …)</span>
        <textarea rows="4" bind:value={form.evidenceJson} placeholder={'{ "get_diagnostics": { "new_js_errors": [] } }'}></textarea>
        {#if formErrors.evidenceJson}<div class="field-error">{formErrors.evidenceJson}</div>{/if}
      </label>
      <div class="row">
        <button class="secondary" onclick={() => { form = emptyCustomCase(); formErrors = {}; }}>Clear form</button>
      </div>
    </section>
  {/if}

  <div class="row run-row">
    <button onclick={run} disabled={!canRun}>{running ? "Running…" : "Run"}</button>
    {#if source === "corpus" && !selectedId}<span class="small muted">Pick a case to run.</span>{/if}
    <span class="small muted">Runs Supervisor → specialists → Adjudicator → Action on the server. Takes 30–120 s.</span>
  </div>

  {#if running}
    <Forge message="Supervisor routing, specialists reviewing, Adjudicator deciding…" startedAt={runStartedAt} />
  {/if}
  {#if runError}<div class="error-box">{runError}</div>{/if}

  {#if result}
    <OutcomeView record={result} {policy} {client} onUpdated={(r) => (result = r)} />
  {/if}
</div>

<style>
  .source { margin: 4px 0 6px; }
  .radio { display: inline-flex; align-items: center; gap: 5px; font-size: 14px; cursor: pointer; }
  .filters input[type="search"] { flex: 1; min-width: 220px; width: auto; }
  .filters select { width: auto; }
  .count { margin: 8px 0 4px; }
  .picker { max-height: 300px; overflow-y: auto; border: 1px solid var(--rv-rule); border-radius: 3px; }
  .picker thead th { position: sticky; top: 0; background: #fff; }
  .preview .request { font-size: 16px; margin: 6px 0 10px; }
  .label-toggle { margin-top: 10px; font-size: 13px; }
  .label-box { margin-top: 6px; padding: 6px 10px; background: #f4efe8; border-radius: 3px; }
  .run-row { margin: 14px 0 4px; }
</style>
