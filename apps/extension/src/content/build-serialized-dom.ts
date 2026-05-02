// Main-thread DOM serializer. Walks the live document and produces the
// SerializedDom payload the dom-analysis worker (or the buildSnapshot pure
// function) consumes.
//
// Mirrors v1 src/content/snapshot.js's image-collection and content-area
// detection logic; the actual heuristic logic lives in
// @tinker/workers/buildSnapshot, so this file is pure DOM I/O.

import type { SerializedContentNode, SerializedDom, SerializedImage } from "@tinker/workers";

const CONTENT_SELECTORS =
  ".entry-content, .post-content, .article-content, article, main, #content, .content";

const SKIP_TAGS = new Set(["script", "style", "noscript", "svg", "iframe"]);

function buildSelector(el: Element): string {
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const cls = Array.from(el.classList).slice(0, 2).join(".");
  if (cls) return `${tag}.${cls}`;
  const parent = el.parentElement;
  if (parent) {
    const siblings = Array.from(parent.children).filter(
      (c) => c.tagName === el.tagName,
    );
    if (siblings.length === 1) return tag;
    const idx = siblings.indexOf(el) + 1;
    return `${tag}:nth-of-type(${idx})`;
  }
  return tag;
}

function serializeImage(img: HTMLImageElement): SerializedImage {
  const parent = img.parentElement;
  const parentSelector = parent ? buildSelector(parent) : "";
  const parentTag = parent ? parent.tagName.toLowerCase() : "";
  const parentIndex = parent
    ? Array.from(parent.children).indexOf(img)
    : 0;
  return {
    src: img.src ?? "",
    dataSrc: img.getAttribute("data-src"),
    dataLazySrc: img.getAttribute("data-lazy-src"),
    dataOriginal: img.getAttribute("data-original"),
    classes: Array.from(img.classList),
    loading: img.loading ?? "",
    parentSelector,
    parentTag,
    parentIndex,
  };
}

function serializeNode(el: Element, depth: number, maxDepth: number): SerializedContentNode {
  const tag = el.tagName.toLowerCase();
  const node: SerializedContentNode = {
    tag,
    id: el.id ?? "",
    classes:
      typeof el.className === "string"
        ? el.className.trim().split(/\s+/).filter(Boolean)
        : Array.from(el.classList),
    children: [],
  };
  if (tag === "img") {
    const img = el as HTMLImageElement;
    if (img.src) node.src = img.src;
    const ds = img.getAttribute("data-src");
    if (ds) node.dataSrc = ds;
  }
  if (depth < maxDepth) {
    for (const child of Array.from(el.children)) {
      if (SKIP_TAGS.has(child.tagName.toLowerCase())) continue;
      node.children.push(serializeNode(child, depth + 1, maxDepth));
    }
  }
  return node;
}

export function buildSerializedDom(): SerializedDom {
  const allImgs = Array.from(document.querySelectorAll("img"));
  const images: SerializedImage[] = allImgs.map(serializeImage);

  const contentEl = document.querySelector(CONTENT_SELECTORS);
  const content = contentEl ? serializeNode(contentEl, 0, 5) : null;

  return {
    title: document.title,
    url: location.href,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    images,
    content,
  };
}
