// Animation tokens — durations and easings used by the scroll-unroll, pulse,
// hover-morph, and scope/mode-underline transitions.

export const Animations = {
  scrollUnrollMs: 250,
  scrollUnrollEase: "cubic-bezier(0.23, 1, 0.32, 1)",

  pulseMs: 1000,

  /** Magenta border morph between hovered elements in Smart Inspect. */
  hoverMorphMs: 180,
  hoverMorphEase: "cubic-bezier(0.2, 0.8, 0.2, 1)",

  /** Mode/scope animated underline. */
  underlineMs: 220,
  underlineEase: "cubic-bezier(0.4, 0, 0.2, 1)",
} as const;
