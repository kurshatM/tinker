<!--
  ScrollPaper.svelte
  Off-white paper slot between the two rods. v1's `.pf-paper`.
-->
<script lang="ts">
  let { domainMode = false, children } = $props<{
    domainMode?: boolean;
    children?: () => unknown;
  }>();
  void domainMode;
  void children;
</script>

<div class="scroll-paper" class:domain-mode={domainMode}>
  <!-- TODO: <slot /> -->
</div>

<style>
  .scroll-paper {
    flex: 1;
    min-width: 0;
    background: var(--scroll-paper);
    border-top: 2px solid var(--ink-faint);
    border-bottom: 2px solid var(--ink-faint);
    color: var(--ink-primary);
    font-family: var(--font-serif);
    padding: 12px 16px;
  }
  .scroll-paper.domain-mode {
    background: var(--scroll-paper-domain);
  }
</style>
