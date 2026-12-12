<!--
  DecisionPanel.svelte — the reviewer's decision on one evaluation
  (POST /v1/cases/:id/decision).
    Approve…  → confirm → the proposed action runs (once), result shown.
    Override… → pick the correct outcome, the rules and a reason → saved as a
                decision (a precedent for later similar cases); the proposed
                action never runs.
  Once decided, shows the saved decision and what the write tool did.
-->
<script lang="ts">
  import {
    type Decision,
    type DecisionResponse,
    type EvaluationRecord,
    type Execution,
    OVERRIDE_OUTCOMES,
    type OverrideOutcome,
    type PolicySummary,
  } from "@tinker/checker/api";
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import { EXECUTION_TEXT, OUTCOME_TEXT, VERDICT_TEXT, formatDate } from "./format.js";

  let {
    client,
    caseId,
    evaluation,
    decision,
    execution,
    policy,
    onDecided,
  }: {
    client: CheckerClient;
    caseId: string;
    evaluation: EvaluationRecord;
    decision: Decision | null;
    execution: Execution | null;
    policy: PolicySummary | null;
    onDecided: (res: DecisionResponse) => void;
  } = $props();

  let mode = $state<"idle" | "approve" | "override">("idle");
  let outcome = $state<OverrideOutcome>("no_violation");
  let ruleIds = $state<string[]>([]);
  let reason = $state("");
  let saving = $state(false);
  let error = $state("");

  const action = $derived(evaluation.proposedAction);
  const reasonOk = $derived(reason.trim().length >= 10);
  const rulesOk = $derived(outcome !== "violation" || ruleIds.length > 0);

  function startOverride() {
    mode = "override";
    error = "";
    // Start from what the agents proposed, so the reviewer edits rather than retypes.
    outcome = evaluation.verdict === "violation" ? "no_violation" : "violation";
    ruleIds = outcome === "violation" ? [...evaluation.citedRuleIds] : [];
    reason = "";
  }

  function toggleRule(id: string, on: boolean) {
    ruleIds = on ? [...new Set([...ruleIds, id])] : ruleIds.filter((r) => r !== id);
  }

  async function submit() {
    saving = true;
    error = "";
    try {
      const res =
        mode === "approve"
          ? await client.decide(caseId, { evaluationId: evaluation.id, decision: "approve" })
          : await client.decide(caseId, {
              evaluationId: evaluation.id,
              decision: "override",
              outcome,
              ruleIds,
              reason: reason.trim(),
            });
      mode = "idle";
      onDecided(res);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      saving = false;
    }
  }
</script>

{#if decision}
  <div class="decided small">
    {#if decision.decision === "approve"}
      <div><span class="badge approved">approved</span> {formatDate(decision.createdAt)}</div>
      {#if execution}
        <div class="exec">
          Write tool (<span class="mono">{execution.tool}</span>):
          <span class="badge {execution.status}">{EXECUTION_TEXT[execution.status]}</span>
          {#if execution.summary}<div class="prewrap">{execution.summary}</div>{/if}
          {#if execution.error}<div class="error-box">{execution.error}</div>{/if}
        </div>
      {/if}
    {:else}
      <div>
        <span class="badge rejected">overridden</span> {formatDate(decision.createdAt)} · the proposed action was not run.
      </div>
      <div class="exec">
        Reviewer's outcome: <strong>{VERDICT_TEXT[decision.outcome]}</strong>
        {#each decision.ruleIds as r (r)}<span class="rule-chip">{r}</span>{/each}
      </div>
      <div class="prewrap">Reason: {decision.reason}</div>
      <div class="muted">Saved as a precedent for later similar cases.</div>
    {/if}
  </div>
{:else if evaluation.status !== "proposed"}
  <div class="small">Reviewer decision recorded: <span class="badge {evaluation.status}">{evaluation.status}</span></div>
{:else if mode === "approve"}
  <div class="confirm">
    <div>Approve and run <strong>{action.label}</strong> now?</div>
    <div class="small muted">The write tool runs this action once. It can't be undone from this page.</div>
    <div class="row">
      <button onclick={submit} disabled={saving}>{saving ? "Running…" : "Approve and run"}</button>
      <button class="secondary" onclick={() => (mode = "idle")} disabled={saving}>Cancel</button>
    </div>
  </div>
{:else if mode === "override"}
  <form class="confirm" onsubmit={(e) => { e.preventDefault(); void submit(); }}>
    <div><strong>Override:</strong> the proposed action won't run. Your decision is saved and used as a precedent.</div>
    <fieldset>
      <legend class="small">Correct outcome</legend>
      {#each OVERRIDE_OUTCOMES as o (o)}
        <label class="radio"><input type="radio" name="outcome" value={o} bind:group={outcome} /> {OUTCOME_TEXT[o]}</label>
      {/each}
    </fieldset>
    <fieldset>
      <legend class="small">Rules {outcome === "violation" ? "broken (at least one)" : "this decision is about (optional)"}</legend>
      <div class="rules">
        {#each policy?.rules ?? [] as r (r.id)}
          <label class="radio rule" title={r.text}>
            <input type="checkbox" checked={ruleIds.includes(r.id)} onchange={(e) => toggleRule(r.id, e.currentTarget.checked)} />
            <span class="mono">{r.id}</span> <span class="small">{r.title}</span>
          </label>
        {/each}
      </div>
      {#if !policy}<div class="small muted">The policy didn't load, so rules can't be picked. Re-check the server.</div>{/if}
    </fieldset>
    <label class="field">
      <span class="label">Reason (required, at least 10 characters)</span>
      <textarea rows="3" bind:value={reason} maxlength="2000"></textarea>
    </label>
    <div class="row">
      <button type="submit" disabled={saving || !reasonOk || !rulesOk}>{saving ? "Saving…" : "Save override"}</button>
      <button type="button" class="secondary" onclick={() => (mode = "idle")} disabled={saving}>Cancel</button>
      {#if !rulesOk}<span class="small muted">Pick at least one broken rule.</span>{/if}
    </div>
  </form>
{:else}
  <div class="row">
    <button onclick={() => { mode = "approve"; error = ""; }}>Approve…</button>
    {#if action.overridable}
      <button class="secondary" onclick={startOverride}>Override…</button>
      <span class="small muted">Nothing runs until you approve.</span>
    {:else}
      <button class="secondary" disabled title="Policy: blocks under R4.3, R4.4 and R4.5 cannot be overridden">Override…</button>
      <span class="small muted">Policy: this block can't be overridden. Nothing runs until you approve.</span>
    {/if}
  </div>
{/if}
{#if error}<div class="error-box">{error}</div>{/if}

<style>
  .confirm { border: 1px solid var(--rv-amber); background: #fbf5e8; padding: 10px 12px; border-radius: 3px; }
  .confirm .row { margin-top: 8px; }
  fieldset { border: none; padding: 0; margin: 10px 0 0; }
  legend { font-weight: 600; margin-bottom: 4px; }
  .radio { display: flex; align-items: center; gap: 6px; font-size: 14px; cursor: pointer; margin: 2px 0; }
  .rules { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 0 12px; }
  .decided > div { margin: 4px 0; }
  .exec { margin-top: 6px; }
  .prewrap { white-space: pre-wrap; }
</style>
