<!--
  PromptInput.svelte
  Underlined text input used by the popup main view, the in-page confirm
  feedback form, and the Smart Inspect anchored prompt overlay.
-->
<script lang="ts">
  let {
    value = $bindable(""),
    placeholder = "Describe what to change...",
    onSubmit,
  } = $props<{
    value?: string;
    placeholder?: string;
    onSubmit?: (value: string) => void;
  }>();
  void onSubmit;
  void value;
  void placeholder;
  // TODO: keydown=Enter -> onSubmit(value.trim()).
</script>

<input class="prompt-input" type="text" bind:value placeholder={placeholder} />

<style>
  .prompt-input {
    width: 100%;
    padding: 6px 0;
    border: none;
    border-bottom: 2px solid var(--ink-faint);
    background: transparent;
    color: var(--ink-primary);
    font-family: inherit;
    font-size: 12px;
    outline: none;
    transition: border-color 0.2s;
  }
  .prompt-input:focus { border-bottom-color: var(--vermillion); }
</style>
