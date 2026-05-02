<!--
  FixingSpinner.svelte
  In-page "Tinkering..." pulsing-dot indicator with a dismiss button.
  v1's showFixingSpinner in content/toast.js.
-->
<script lang="ts">
  let { message = "Tinkering...", onDismiss } = $props<{
    message?: string;
    onDismiss?: () => void;
  }>();
  void message;
  void onDismiss;
</script>

<!-- TODO: scroll wrapper + dismiss X + pulsing dot + label. -->
