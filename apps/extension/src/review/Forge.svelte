<!--
  Forge.svelte — loading state for long evaluations: the two-frame anvil
  animation (same frames and timing as the popup's forge view) plus the shared
  @tinker/ui ProgressBar. ForgeHammer in @tinker/ui is still a stub, so the
  frames are rendered here.
-->
<script lang="ts">
  import ProgressBar from "@tinker/ui/components/ProgressBar.svelte";

  let {
    message = "Running agents…",
    startedAt = Date.now(),
  }: { message?: string; startedAt?: number } = $props();

  let elapsed = $state(0);
  $effect(() => {
    const t = setInterval(() => {
      elapsed = Math.round((Date.now() - startedAt) / 1000);
    }, 500);
    return () => clearInterval(t);
  });
</script>

<div class="forge" role="status" aria-live="polite">
  <div class="forge-animation" aria-hidden="true">
    <img src="/icons/forge-frame1.png" alt="" class="forge-frame forge-frame1" />
    <img src="/icons/forge-frame2.png" alt="" class="forge-frame forge-frame2" />
  </div>
  <div class="bar"><ProgressBar indeterminate={true} /></div>
  <div class="msg">{message} <span class="muted">({elapsed}s)</span></div>
</div>

<style>
  .forge { text-align: center; padding: 18px 0 10px; }
  .forge-animation { position: relative; width: 64px; height: 64px; margin: 0 auto 10px; }
  .forge-frame { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .forge-frame1 { animation: frame-swap 700ms steps(1) infinite; }
  .forge-frame2 { opacity: 0; animation: frame-swap-inv 700ms steps(1) infinite; }
  @keyframes frame-swap { 0% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 1; } }
  @keyframes frame-swap-inv { 0% { opacity: 0; } 50% { opacity: 1; } 100% { opacity: 0; } }
  .bar { max-width: 320px; margin: 0 auto 8px; }
  .msg { font-size: 13px; color: var(--rv-ink-2); }
</style>
