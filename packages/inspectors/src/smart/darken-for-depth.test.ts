import { describe, expect, it } from "vitest";
import { darkenForDepth } from "./Highlighter.js";

function rgbChannel(rgba: string, index: 0 | 1 | 2): number {
  const match = rgba.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),/);
  const value = match?.[index + 1];
  if (!value) throw new Error(`Unexpected rgba format: ${rgba}`);
  return Number.parseInt(value, 10);
}

describe("darkenForDepth", () => {
  it("returns the base color at depth 0", () => {
    expect(darkenForDepth("190, 165, 219", 0)).toBe("rgba(190, 165, 219, 0.55)");
  });

  it("darkens RGB channels at each successive depth", () => {
    const d0 = darkenForDepth("100, 100, 100", 0);
    const d1 = darkenForDepth("100, 100, 100", 1);
    const d2 = darkenForDepth("100, 100, 100", 2);
    const d3 = darkenForDepth("100, 100, 100", 3);
    expect(rgbChannel(d0, 0)).toBe(100);
    expect(rgbChannel(d1, 0)).toBeLessThan(rgbChannel(d0, 0));
    expect(rgbChannel(d2, 0)).toBeLessThan(rgbChannel(d1, 0));
    expect(rgbChannel(d3, 0)).toBeLessThan(rgbChannel(d2, 0));
  });

  it("clamps depth values above the cap to the cap", () => {
    expect(darkenForDepth("100, 100, 100", 99)).toBe(darkenForDepth("100, 100, 100", 3));
  });

  it("treats negative depth as 0", () => {
    expect(darkenForDepth("190, 165, 219", -2)).toBe(darkenForDepth("190, 165, 219", 0));
  });

  it("preserves the constant base alpha", () => {
    expect(darkenForDepth("0, 0, 0", 1)).toMatch(/0\.55\)$/);
    expect(darkenForDepth("255, 0, 128", 3)).toMatch(/0\.55\)$/);
  });

  it("preserves channel ratios when darkening (no per-channel skew)", () => {
    const d1 = darkenForDepth("200, 100, 50", 1);
    const r = rgbChannel(d1, 0);
    const g = rgbChannel(d1, 1);
    const b = rgbChannel(d1, 2);
    expect(r / g).toBeCloseTo(2, 0);
    expect(g / b).toBeCloseTo(2, 0);
  });
});
