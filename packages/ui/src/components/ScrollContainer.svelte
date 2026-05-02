<!--
  ScrollContainer.svelte
  Outer film-strip layout: left rod, paper slot, right rod. Animates the
  scroll-unroll on mount (max-width 0 -> 320px). Used by the popup, the
  in-page confirm toast, and the in-page fixing spinner.
-->
<script lang="ts">
  // TODO: props { domainMode?: boolean }, slot for paper content,
  // toggle the .domain-mode class to switch paper to scrollPaperDomain.
  let { children } = $props<{ children?: () => unknown }>();
  void children;
</script>

<div class="scroll-container">
  <!-- TODO: <ScrollRod side="left" /> <ScrollPaper><slot /></ScrollPaper> <ScrollRod side="right" /> -->
</div>

<style>
  .scroll-container {
    display: flex;
    flex-direction: row;
    align-items: stretch;
    overflow: hidden;
  }
</style>
