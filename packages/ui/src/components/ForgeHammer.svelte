<!--
  ForgeHammer.svelte
  The two-frame anvil-and-hammer loading animation. Frames live at
  `apps/extension/public/icons/forge-frame1.png` and `forge-frame2.png`.
-->
<script lang="ts">
  // TODO: prop { running: boolean }, swap frame every ~250ms while running.
  let { running = true } = $props<{ running?: boolean }>();
  void running;
</script>

<div class="forge-hammer">
  <!-- TODO: <img> swapping between forge-frame1 and forge-frame2. -->
</div>

<style>
  .forge-hammer {
    width: 32px;
    height: 32px;
  }
</style>
