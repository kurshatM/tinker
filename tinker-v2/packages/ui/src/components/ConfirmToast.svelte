<!--
  ConfirmToast.svelte
  In-page "Does this look right?" toast. Hosted in a closed shadow root by the
  content script (open under DEV per STACK.md §10 Q6 default). v1's
  showConfirmToast in content/toast.js.
-->
<script lang="ts">
  // TODO: events { confirm, reject } and a feedback-form sub-state.
  let { onConfirm, onReject } = $props<{
    onConfirm?: () => void;
    onReject?: (feedback: string) => void;
  }>();
  void onConfirm;
  void onReject;
</script>

<!-- TODO: <ScrollContainer><ScrollPaper>question + yes/no buttons</ScrollPaper></ScrollContainer> -->
