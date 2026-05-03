// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import type { SerializedClassifyNode } from "@tinker/workers";
import { selectorFor, serializeDom } from "./serialize-dom.js";

beforeEach(() => {
  document.body.innerHTML = "";
});

function mockRect(el: Element, width: number, height: number, x = 0, y = 0): void {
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

describe("selectorFor", () => {
  it("returns #id when an id is present on the target", () => {
    document.body.innerHTML = `<div><span id="leaf">hi</span></div>`;
    const leaf = document.getElementById("leaf");
    if (!leaf) throw new Error("fixture broke");
    expect(selectorFor(leaf)).toBe("#leaf");
  });

  it("anchors at the nearest ancestor id and returns the path below it", () => {
    document.body.innerHTML = `<div id="root"><section><p>one</p><p>two</p></section></div>`;
    const target = document.body.querySelector("section > p:nth-of-type(2)");
    if (!target) throw new Error("fixture broke");
    expect(selectorFor(target)).toBe("#root > section:nth-of-type(1) > p:nth-of-type(2)");
  });

  it("escapes special characters in ids", () => {
    document.body.innerHTML = `<div id="a.b">x</div>`;
    const el = document.getElementById("a.b");
    if (!el) throw new Error("fixture broke");
    expect(selectorFor(el)).toContain("\\");
  });
});

describe("serializeDom", () => {
  it("emits one node per laid-out child", () => {
    document.body.innerHTML = `<div id="root"><span>one</span><span>two</span></div>`;
    const root = document.getElementById("root");
    if (!root) throw new Error("fixture broke");
    mockRect(root, 200, 200);
    for (const child of Array.from(root.children)) mockRect(child, 50, 30);

    const parsed = JSON.parse(serializeDom(root)) as SerializedClassifyNode;
    expect(parsed.tag).toBe("DIV");
    expect(parsed.children).toHaveLength(2);
  });

  it("skips invisible (zero-rect) children", () => {
    document.body.innerHTML =
      `<div id="root"><span class="visible">a</span><span class="hidden">b</span></div>`;
    const root = document.getElementById("root");
    const visible = root?.querySelector(".visible");
    const hidden = root?.querySelector(".hidden");
    if (!root || !visible || !hidden) throw new Error("fixture broke");
    mockRect(root, 200, 200);
    mockRect(visible, 50, 30);
    mockRect(hidden, 0, 0);

    const parsed = JSON.parse(serializeDom(root)) as SerializedClassifyNode;
    expect(parsed.children).toHaveLength(1);
    expect(parsed.children[0]?.classes).toEqual(["visible"]);
  });

  it("skips elements with the overlay-host attribute", () => {
    document.body.innerHTML =
      `<div id="root"><span class="page">x</span><div data-tinker-overlay="true">y</div></div>`;
    const root = document.getElementById("root");
    const page = root?.querySelector(".page");
    const overlay = root?.querySelector("[data-tinker-overlay]");
    if (!root || !page || !overlay) throw new Error("fixture broke");
    mockRect(root, 200, 200);
    mockRect(page, 50, 30);
    mockRect(overlay, 200, 200);

    const parsed = JSON.parse(serializeDom(root)) as SerializedClassifyNode;
    expect(parsed.children).toHaveLength(1);
  });

  it("skips script/style/meta-style tags entirely", () => {
    document.body.innerHTML =
      `<div id="root"><span class="keep">a</span><script>nope</script><style>x{}</style></div>`;
    const root = document.getElementById("root");
    const keep = root?.querySelector(".keep");
    if (!root || !keep) throw new Error("fixture broke");
    mockRect(root, 200, 200);
    mockRect(keep, 50, 30);
    for (const sib of Array.from(root.children)) {
      if (sib !== keep) mockRect(sib, 0, 0);
    }

    const parsed = JSON.parse(serializeDom(root)) as SerializedClassifyNode;
    expect(parsed.children).toHaveLength(1);
  });

  it("captures direct text but not descendant text", () => {
    document.body.innerHTML = `<div id="root">parent only<span>child only</span></div>`;
    const root = document.getElementById("root");
    if (!root) throw new Error("fixture broke");
    mockRect(root, 200, 200);
    if (root.firstElementChild) mockRect(root.firstElementChild, 50, 30);

    const parsed = JSON.parse(serializeDom(root)) as SerializedClassifyNode;
    expect(parsed.directText).toBe("parent only");
    expect(parsed.children[0]?.directText).toBe("child only");
  });
});
