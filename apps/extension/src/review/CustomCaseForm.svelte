<!--
  CustomCaseForm.svelte — paste a case (request, page snapshot, CSS/JS,
  optional recorded evidence) and add it to the queue (POST /v1/cases).
  Running it is a separate step, from the case view.
-->
<script lang="ts">
  import { type CheckerClient, errorMessage } from "./api-client.js";
  import { type CustomCaseForm, buildCustomCaseRequest, emptyCustomCase } from "./custom-case.js";

  let {
    client,
    onCreated,
    onCancel,
  }: { client: CheckerClient; onCreated: (id: string) => void; onCancel: () => void } = $props();

  let form = $state<CustomCaseForm>(emptyCustomCase());
  let formErrors = $state<Partial<Record<keyof CustomCaseForm, string>>>({});
  let saving = $state(false);
  let error = $state("");

  async function save() {
    error = "";
    const built = buildCustomCaseRequest(form);
    if (!built.ok) {
      formErrors = built.errors;
      error = "Fix the highlighted fields first.";
      return;
    }
    formErrors = {};
    saving = true;
    try {
      const res = await client.createCase(built.body);
      form = emptyCustomCase();
      onCreated(res.id);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      saving = false;
    }
  }
</script>

<section class="card">
  <h3>Add a custom case</h3>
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
    <button onclick={save} disabled={saving}>{saving ? "Adding…" : "Add to queue"}</button>
    <button class="secondary" onclick={onCancel} disabled={saving}>Cancel</button>
  </div>
  {#if error}<div class="error-box">{error}</div>{/if}
</section>
