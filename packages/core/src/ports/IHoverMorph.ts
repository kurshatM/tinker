// IHoverMorph — drives the magenta border that smoothly translates and resizes
// between hovered elements (the "framer-style" inspector animation in the
// brief). Default impl is the `packages/vendor/hover-morph/` slot.

export interface HoverTarget {
  rect: { x: number; y: number; width: number; height: number };
}

export interface IHoverMorph {
  attach(host: HTMLElement | ShadowRoot): void;
  /** Move the border to wrap a new target. Pass null to hide. */
  setTarget(target: HoverTarget | null): void;
  detach(): void;
}
