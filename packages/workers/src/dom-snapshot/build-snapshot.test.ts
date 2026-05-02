import { describe, expect, it } from "vitest";
import type { SerializedDom } from "../rpc/comlink-types.js";
import { buildSnapshot } from "./build-snapshot.js";

function image(overrides: Partial<SerializedDom["images"][number]> = {}): SerializedDom["images"][number] {
  return {
    src: "",
    dataSrc: null,
    dataLazySrc: null,
    dataOriginal: null,
    classes: [],
    loading: "",
    parentSelector: "div",
    parentTag: "div",
    parentIndex: 0,
    ...overrides,
  };
}

function baseDom(overrides: Partial<SerializedDom> = {}): SerializedDom {
  return {
    title: "Example",
    url: "https://example.com",
    viewport: { width: 1280, height: 720 },
    images: [],
    content: null,
    ...overrides,
  };
}

describe("buildSnapshot", () => {
  it("falls back to 'img' when there is at most one image", () => {
    const out = buildSnapshot(baseDom({ images: [image({ src: "https://x/y.png" })] }));
    expect(out.imageSelector).toBe("img");
    expect(out.imageCount).toBe(1);
    expect(out.exampleSrc).toBe("https://x/y.png");
  });

  it("uses the most-populated parent's selector when multiple images share a parent", () => {
    const dom = baseDom({
      images: [
        image({ parentSelector: "div.gallery", classes: ["thumb"] }),
        image({ parentSelector: "div.gallery", classes: ["thumb"] }),
        image({ parentSelector: "div.gallery", classes: ["thumb"] }),
        image({ parentSelector: "section.hero", classes: [] }),
      ],
    });
    const out = buildSnapshot(dom);
    expect(out.imageSelector).toBe("div.gallery img.thumb");
    expect(out.imageCount).toBe(3);
  });

  it("falls back to descendant 'parent img' when no shared class", () => {
    const dom = baseDom({
      images: [
        image({ parentSelector: "div.x", classes: ["a"] }),
        image({ parentSelector: "div.x", classes: ["b"] }),
      ],
    });
    expect(buildSnapshot(dom).imageSelector).toBe("div.x img");
  });

  it("falls back to top-class when no parent group has 2+ images", () => {
    const dom = baseDom({
      images: [
        image({ parentSelector: "p:nth-of-type(1)", classes: ["card"] }),
        image({ parentSelector: "p:nth-of-type(2)", classes: ["card"] }),
        image({ parentSelector: "p:nth-of-type(3)", classes: ["other"] }),
      ],
    });
    expect(buildSnapshot(dom).imageSelector).toBe("img.card");
  });

  it("flags hasLazyImages when any image has data-src or loading=lazy", () => {
    expect(
      buildSnapshot(
        baseDom({
          images: [image({ src: "x", loading: "lazy" })],
        }),
      ).hasLazyImages,
    ).toBe(true);

    expect(
      buildSnapshot(
        baseDom({
          images: [image({ src: "x", loading: "eager" })],
        }),
      ).hasLazyImages,
    ).toBe(false);
  });

  it("truncates exampleSrc to 120 chars", () => {
    const long = "https://example.com/" + "a".repeat(200);
    const out = buildSnapshot(baseDom({ images: [image({ src: long })] }));
    expect(out.exampleSrc.length).toBe(120);
  });

  it("walks the content tree to produce an outline", () => {
    const out = buildSnapshot(
      baseDom({
        content: {
          tag: "article",
          id: "main",
          classes: ["post"],
          children: [
            {
              tag: "h1",
              id: "",
              classes: [],
              children: [],
            },
            {
              tag: "p",
              id: "",
              classes: [],
              children: [
                {
                  tag: "img",
                  id: "",
                  classes: [],
                  src: "https://x/y.png",
                  children: [],
                },
              ],
            },
          ],
        },
      }),
    );
    expect(out.contentOutline).toContain("article#main.post");
    expect(out.contentOutline).toContain("h1");
    expect(out.contentOutline).toContain("[src=https://x/y.png]");
  });

  it("collapses long sibling lists in the outline", () => {
    const children = Array.from({ length: 20 }, () => ({
      tag: "li",
      id: "",
      classes: [],
      children: [],
    }));
    const out = buildSnapshot(
      baseDom({
        content: {
          tag: "ul",
          id: "",
          classes: [],
          children,
        },
      }),
    );
    expect(out.contentOutline).toContain("ul (20 children)");
    expect(out.contentOutline).toMatch(/more similar elements/);
  });

  it("returns the no-content placeholder when content is null", () => {
    expect(buildSnapshot(baseDom({ content: null })).contentOutline).toBe(
      "(no content container found)",
    );
  });

  it("emits up to 3 image samples with attribute fields", () => {
    const dom = baseDom({
      images: [
        image({ src: "a", classes: ["x", "y"], loading: "eager" }),
        image({ src: "b", dataSrc: "B", classes: ["x"] }),
        image({ src: "c" }),
        image({ src: "d" }),
      ],
    });
    const out = buildSnapshot(dom);
    expect(out.imageSamples).toHaveLength(3);
    expect(out.imageSamples[0]).toMatchObject({ src: "a", class: "x y", loading: "eager" });
    expect(out.imageSamples[1]).toMatchObject({ "data-src": "B" });
  });
});
