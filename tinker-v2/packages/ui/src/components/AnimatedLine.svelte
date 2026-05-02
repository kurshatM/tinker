<!--
  AnimatedLine.svelte
  Underline that morphs (translate + width) between the active option in a
  segmented control. v1's `popup/animated-line.js`. Used for the
  Page/Domain scope toggle and the Quick/Verified/Perfected mode toggle.
-->
<script lang="ts">
  // TODO: prop { selector: string } pointing to the active option, plus
  // `animate(from: HTMLElement, to: HTMLElement)` and `position(el)` methods.
  let { initial } = $props<{ initial?: HTMLElement | null }>();
  void initial;
</script>

<div class="animated-line"></div>

<style>
  .animated-line {
    position: absolute;
    bottom: 0;
    height: 2px;
    background: var(--vermillion);
    transition: transform var(--underline-ms) var(--underline-ease),
      width var(--underline-ms) var(--underline-ease);
  }
</style>
