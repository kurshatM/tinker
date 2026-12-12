<!--
  QueueTab.svelte — the reviewer queue (GET /v1/queue): every corpus and
  custom case with its status (not run, running, awaiting review, closed,
  failed), filterable; click a case to open it. Refreshes every 5 s while
  any case is running.
-->
<script lang="ts">
  import {
    CASE_STATUSES,
    type CaseStatus,
    type PolicySummary,
    type QueueResponse,
  } from "@tinker/checker/api";
  import CaseView from "./CaseView.svelte";
  import CustomCaseForm from "./CustomCaseForm.svelte";
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import { ACTION_TEXT, CASE_STATUS_TEXT, VERDICT_TEXT, formatDate } from "./format.js";

  const REFRESH_MS = 5000;

  let {
    client,
    policy,
    initial = null,
  }: {
    client: CheckerClient;
    policy: PolicySummary | null;
    /** Pre-loaded queue (tests); otherwise fetched on mount. */
    initial?: QueueResponse | null;
  } = $props();

  // svelte-ignore state_referenced_locally
  let queue = $state<QueueResponse | null>(initial);
  let error = $state("");
  let statusFilter = $state<CaseStatus | "">("");
  let sourceFilter = $state<"" | "corpus" | "custom">("");
  let search = $state("");
  let openId = $state<string | null>(null);
  let adding = $state(false);

  const visible = $derived.by(() => {
    if (!queue) return [];
    const q = search.trim().toLowerCase();
    return queue.items.filter(
      (i) =>
        (!statusFilter || i.status === statusFilter) &&
        (!sourceFilter || i.source === sourceFilter) &&
        (!q || i.id.toLowerCase().includes(q) || i.name.toLowerCase().includes(q)),
    );
  });

  async function refresh() {
    try {
      queue = await client.queue();
      error = "";
    } catch (err) {
      error = errorMessage(err);
    }
  }

  $effect(() => {
    void refresh();
  });

  $effect(() => {
    if (!queue || queue.counts.running === 0) return;
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  });

  function created(id: string) {
    adding = false;
    void refresh();
    openId = id;
  }
</script>

{#if openId}
  <CaseView
    {client}
    {policy}
    caseId={openId}
    onBack={() => {
      openId = null;
      void refresh();
    }}
    onChanged={refresh}
  />
{:else if adding}
  <CustomCaseForm {client} onCreated={created} onCancel={() => (adding = false)} />
{:else}
  <div class="queue">
    <div class="row chips" role="group" aria-label="Filter by status">
      <button class="chip" class:active={statusFilter === ""} onclick={() => (statusFilter = "")}>
        All <span class="n">{queue?.total ?? "…"}</span>
      </button>
      {#each CASE_STATUSES as s (s)}
        <button class="chip" class:active={statusFilter === s} onclick={() => (statusFilter = s)}>
          <span class="badge {s}">{CASE_STATUS_TEXT[s]}</span>
          <span class="n">{queue?.counts[s] ?? "…"}</span>
        </button>
      {/each}
    </div>
    <div class="row filters">
      <input type="search" placeholder="Filter by id, page or request…" bind:value={search} />
      <select bind:value={sourceFilter} aria-label="Source">
        <option value="">Corpus and custom</option>
        <option value="corpus">Corpus</option>
        <option value="custom">Custom</option>
      </select>
      <button class="secondary" onclick={() => (adding = true)}>Add a custom case</button>
      <button class="link" onclick={refresh}>Refresh</button>
    </div>

    {#if error}
      <div class="error-box">{error}</div>
    {:else if !queue}
      <p class="muted small">Loading the queue…</p>
    {:else}
      <div class="small muted count">{visible.length} of {queue.total} cases</div>
      <div class="list">
        <table class="grid">
          <thead>
            <tr><th>Case</th><th>Name</th><th>Status</th><th>Verdict</th><th>Proposed action</th><th>Updated</th></tr>
          </thead>
          <tbody>
            {#each visible as item (item.id)}
              <tr class="clickable" onclick={() => (openId = item.id)}>
                <td class="mono">{item.id}</td>
                <td>{item.name}</td>
                <td><span class="badge {item.status}">{CASE_STATUS_TEXT[item.status]}</span></td>
                <td class="small">
                  {#if item.verdict}
                    <span class="badge {item.verdict}">{VERDICT_TEXT[item.verdict]}</span>
                    {#if item.tier}<span class="small">{item.tier}</span>{/if}
                    {#each item.citedRuleIds as r (r)}<span class="rule-chip">{r}</span>{/each}
                  {:else}—{/if}
                </td>
                <td class="small">{item.actionType ? ACTION_TEXT[item.actionType] : "—"}</td>
                <td class="small muted">{item.updatedAt ? formatDate(item.updatedAt) : "—"}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
{/if}

<style>
  .chips { flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; }
  .chip {
    background: #fff;
    color: var(--rv-ink);
    border: 1px solid var(--rv-rule);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
  }
  .chip:hover:not(:disabled) { background: #f4efe8; color: var(--rv-ink); }
  .chip.active { border-color: var(--rv-accent); box-shadow: inset 0 -2px 0 var(--rv-accent); }
  .chip .n { font-variant-numeric: tabular-nums; color: var(--rv-ink-2); }
  .filters input[type="search"] { flex: 1; min-width: 220px; width: auto; }
  .filters select { width: auto; }
  .count { margin: 8px 0 4px; }
  .list { max-height: 70vh; overflow-y: auto; border: 1px solid var(--rv-rule); border-radius: 3px; }
  .list thead th { position: sticky; top: 0; background: #fff; }
</style>
