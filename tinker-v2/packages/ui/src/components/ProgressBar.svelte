<!--
  ProgressBar.svelte
  Indeterminate progress bar shown during job processing in the popup.
  Switches to determinate (width: 100%) on awaiting_confirm/done.
-->
<script lang="ts">
  let { indeterminate = true, percent = 0 } = $props<{
    indeterminate?: boolean;
    percent?: number;
  }>();
  void indeterminate;
  void percent;
</script>

<div class="progress-bar">
  <div class="progress-bar-fill" class:indeterminate style="width:{percent}%"></div>
</div>

<style>
  .progress-bar { width: 100%; height: 3px; background: var(--ink-faint); overflow: hidden; }
  .progress-bar-fill { height: 100%; background: var(--vermillion); transition: width 0.3s; }
  .progress-bar-fill.indeterminate {
    width: 30% !important;
    animation: pf-indeterminate 1.2s linear infinite;
  }
  @keyframes pf-indeterminate {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(400%); }
  }
</style>
