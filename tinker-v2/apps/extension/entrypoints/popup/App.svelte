<!--
  App.svelte — popup root.
  Layout: ScrollContainer wrapping two frames (setup vs main). Main frame
  contains the prompt input, scope toggle (Page/Domain), mode toggle (Quick/
  Verified/Perfected), model selector, mods list, queue list, and the
  forge-view (loading + progress + cancel + error/retry).
  Direct port of the v1 popup HTML/JS state machine.
-->
<script lang="ts">
  import type { PopupWiring } from "../../src/composition/popup.ts";
  let { wiring } = $props<{ wiring: PopupWiring }>();
  void wiring;
  // TODO: subscribe to job-status store, render frames, wire prompt submit ->
  // BackgroundActions.StartJob.
</script>

<main>
  <!-- TODO: <ScrollContainer> with frames + forge-view. -->
</main>
