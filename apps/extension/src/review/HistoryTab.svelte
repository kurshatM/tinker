<!--
  HistoryTab.svelte — past evaluations (GET /v1/evaluations), newest first,
  with click-through to the full outcome view.
-->
<script lang="ts">
  import type {
    EvaluationRecord,
    EvaluationSummary,
    PolicySummary,
  } from "@tinker/checker/api";
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import { VERDICT_TEXT, formatDate, snippet } from "./format.js";
  import OutcomeView from "./OutcomeView.svelte";

  const PAGE_SIZE = 50;

  let { client, policy }: { client: CheckerClient; policy: PolicySummary | null } = $props();

  let items = $state<EvaluationSummary[]>([]);
  let total = $state(0);
  let loading = $state(false);
  let listError = $state("");
  let loadedOnce = $state(false);

  let detail = $state<EvaluationRecord | null>(null);
  let detailLoading = $state(false);
  let detailError = $state("");

  async function refresh() {
    loading = true;
    listError = "";
    try {
      const res = await client.listEvaluations(PAGE_SIZE, 0);
      items = res.items;
      total = res.total;
      loadedOnce = true;
    } catch (err) {
      listError = errorMessage(err);
    } finally {
      loading = false;
    }
  }

  async function loadMore() {
    loading = true;
    listError = "";
    try {
      const res = await client.listEvaluations(PAGE_SIZE, items.length);
      const seen = new Set(items.map((i) => i.id));
      items = [...items, ...res.items.filter((i) => !seen.has(i.id))];
      total = res.total;
    } catch (err) {
      listError = errorMessage(err);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void refresh();
  });

  async function open(id: string) {
    detailLoading = true;
    detailError = "";
    detail = null;
    try {
      const res = await client.getEvaluation(id);
      detail = res.evaluation;
    } catch (err) {
      detailError = errorMessage(err);
    } finally {
      detailLoading = false;
    }
  }

  function back() {
    detail = null;
    detailError = "";
    void refresh();
  }

  function onUpdated(r: EvaluationRecord) {
    detail = r;
    items = items.map((i) => (i.id === r.id ? { ...i, status: r.status } : i));
  }
</script>

{#if detail || detailLoading || detailError}
  <div class="row">
    <button class="link" onclick={back}>← Back to history</button>
  </div>
  {#if detailLoading}
    <p class="muted small">Loading evaluation…</p>
  {:else if detailError}
    <div class="error-box">{detailError}</div>
  {:else if detail}
    <OutcomeView record={detail} {policy} {client} {onUpdated} />
  {/if}
{:else}
  <div class="row head">
    <h2>Past evaluations</h2>
    <span class="small muted">{loadedOnce ? `${items.length} of ${total}` : ""}</span>
    <span class="spacer"></span>
    <button class="secondary" onclick={refresh} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
  </div>
  {#if listError}<div class="error-box">{listError}</div>{/if}

  {#if loadedOnce && items.length === 0}
    <p class="muted">No evaluations yet. Run a case from the Run tab.</p>
  {:else if items.length}
    <table class="grid">
      <thead>
        <tr><th>Created</th><th>Case</th><th>Request</th><th>Verdict</th><th>Tier</th><th>Rules</th><th>Proposed action</th><th>Status</th></tr>
      </thead>
      <tbody>
        {#each items as it (it.id)}
          <tr class="clickable" onclick={() => open(it.id)}>
            <td class="small nowrap">{formatDate(it.createdAt)}</td>
            <td class="mono small">{it.caseId}</td>
            <td class="small">{snippet(it.request, 70)}</td>
            <td><span class="badge {it.verdict}">{VERDICT_TEXT[it.verdict as keyof typeof VERDICT_TEXT] ?? it.verdict}</span></td>
            <td class="small">{it.tier ?? "—"}</td>
            <td>{#each it.citedRuleIds as r (r)}<span class="rule-chip">{r}</span>{/each}</td>
            <td class="small">{it.actionLabel}</td>
            <td><span class="badge {it.status}">{it.status}</span></td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if items.length < total}
      <div class="row more">
        <button class="secondary" onclick={loadMore} disabled={loading}>{loading ? "Loading…" : "Load more"}</button>
      </div>
    {/if}
  {/if}
{/if}

<style>
  .head { margin: 6px 0 10px; }
  .nowrap { white-space: nowrap; }
  .more { margin-top: 12px; justify-content: center; }
</style>
