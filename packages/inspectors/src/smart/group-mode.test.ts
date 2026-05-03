// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { groupAncestor } from "./group-mode.js";

beforeEach(() => {
  document.body.innerHTML = "";
});

function mockRect(
  el: Element,
  width: number,
  height: number,
  x = 0,
  y = 0,
): void {
  el.getBoundingClientRect = (): DOMRect =>
    ({
      x,
      y,
      width,
      height,
      top: y,
      left: x,
      right: x + width,
      bottom: y + height,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("groupAncestor", () => {
  it("returns the element itself when no card-like ancestor exists", () => {
    document.body.innerHTML = `<div id="root"><span id="leaf">label</span></div>`;
    const leaf = document.getElementById("leaf");
    if (!leaf) throw new Error("fixture broke");
    mockRect(leaf, 50, 20);
    mockRect(leaf.parentElement as Element, 60, 30);
    expect(groupAncestor(leaf)).toBe(leaf);
  });

  it("expands to a card-like ancestor when present", () => {
    document.body.innerHTML = `
      <div id="card" style="padding: 24px; background: rgb(255, 240, 230);">
        <span id="leaf">label</span>
      </div>
    `;
    const leaf = document.getElementById("leaf");
    const card = document.getElementById("card");
    if (!leaf || !card) throw new Error("fixture broke");
    mockRect(leaf, 50, 20);
    mockRect(card, 400, 400);
    expect(groupAncestor(leaf)).toBe(card);
  });

  it("does not expand when the ancestor is not meaningfully larger", () => {
    document.body.innerHTML = `
      <div id="ancestor" style="padding: 24px; background: rgb(255, 240, 230);">
        <span id="leaf">label</span>
      </div>
    `;
    const leaf = document.getElementById("leaf");
    const ancestor = document.getElementById("ancestor");
    if (!leaf || !ancestor) throw new Error("fixture broke");
    mockRect(leaf, 100, 100);
    mockRect(ancestor, 110, 110);
    expect(groupAncestor(leaf)).toBe(leaf);
  });

  it("does not expand when the ancestor has insufficient padding", () => {
    document.body.innerHTML = `
      <div id="ancestor" style="padding: 0; background: rgb(255, 240, 230);">
        <span id="leaf">label</span>
      </div>
    `;
    const leaf = document.getElementById("leaf");
    const ancestor = document.getElementById("ancestor");
    if (!leaf || !ancestor) throw new Error("fixture broke");
    mockRect(leaf, 50, 20);
    mockRect(ancestor, 400, 400);
    expect(groupAncestor(leaf)).toBe(leaf);
  });

  it("does not expand when the ancestor has a transparent background", () => {
    document.body.innerHTML = `
      <div id="ancestor" style="padding: 24px;">
        <span id="leaf">label</span>
      </div>
    `;
    const leaf = document.getElementById("leaf");
    const ancestor = document.getElementById("ancestor");
    if (!leaf || !ancestor) throw new Error("fixture broke");
    mockRect(leaf, 50, 20);
    mockRect(ancestor, 400, 400);
    expect(groupAncestor(leaf)).toBe(leaf);
  });
});
