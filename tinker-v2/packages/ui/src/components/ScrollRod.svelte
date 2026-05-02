<!--
  ScrollRod.svelte
  Vermillion side-bar with sprocket holes (12px wide, repeating SVG pattern).
  v1's `.scroll-rod` / `.pf-rod`. Reusable for popup AND in-page toast.
-->
<script lang="ts">
  // TODO: prop { side: "left" | "right" }, render an SVG-pattern background.
  let { side = "left" } = $props<{ side?: "left" | "right" }>();
  void side;
</script>

<div class="scroll-rod"></div>

<style>
  .scroll-rod {
    width: 12px;
    flex-shrink: 0;
    background: var(--vermillion);
    position: relative;
    overflow: hidden;
  }
  /* TODO: ::after with the sprocket-hole SVG repeating pattern. */
</style>
