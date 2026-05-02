/**
 * Generic animated underline factory.
 * Used for both scope toggle and mode toggle.
 */
export function createAnimatedLine(parentEl, lineEl) {
  return {
    position(target) {
      const parentRect = parentEl.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      lineEl.style.left = (targetRect.left - parentRect.left) + "px";
      lineEl.style.width = targetRect.width + "px";
    },
    animate(from, to) {
      const parentRect = parentEl.getBoundingClientRect();
      const fromRect = from.getBoundingClientRect();
      const toRect = to.getBoundingClientRect();
      const fromLeft = fromRect.left - parentRect.left;
      const toLeft = toRect.left - parentRect.left;

      const expandLeft = Math.min(fromLeft, toLeft);
      const expandWidth = Math.max(fromRect.right, toRect.right) - Math.min(fromRect.left, toRect.left);
      lineEl.style.left = expandLeft + "px";
      lineEl.style.width = expandWidth + "px";

      setTimeout(() => {
        lineEl.style.left = toLeft + "px";
        lineEl.style.width = toRect.width + "px";
      }, 150);
    },
  };
}
