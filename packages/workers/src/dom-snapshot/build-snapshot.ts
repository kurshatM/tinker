// Pure snapshot-builder. Operates on a SerializedDom (no DOM access required)
// so this function runs identically on the main thread or inside a worker.
// Direct port of v1's `getDomSnapshot` from src/content/snapshot.js, with
// the live-DOM reads replaced by lookups against the serialized payload.

import type { DomSnapshot } from "@tinker/core";
import type {
  SerializedContentNode,
  SerializedDom,
  SerializedImage,
} from "../rpc/comlink-types.js";

const MAX_IMAGE_SAMPLES = 3;
const MAX_OUTLINE_DEPTH = 4;
const MAX_OUTLINE_LINES = 40;

export function buildSnapshot(serialized: SerializedDom): DomSnapshot {
  const allImages = serialized.images;
  let imageSelector = "img";
  let matchedImages = allImages;

  if (allImages.length > 1) {
    // Group images by parent selector — pick the most-populated parent.
    const parentGroups = new Map<string, SerializedImage[]>();
    for (const img of allImages) {
      const key = img.parentSelector;
      const arr = parentGroups.get(key);
      if (arr) arr.push(img);
      else parentGroups.set(key, [img]);
    }

    let bestParent: string | null = null;
    let bestCount = 0;
    for (const [parent, imgs] of parentGroups) {
      if (imgs.length > bestCount) {
        bestCount = imgs.length;
        bestParent = parent;
      }
    }

    if (!bestParent || bestCount < 2) {
      // Fall back: pick the most common class across all images.
      const classCounts: Record<string, number> = {};
      for (const img of allImages) {
        for (const cls of img.classes) {
          classCounts[cls] = (classCounts[cls] ?? 0) + 1;
        }
      }
      const topClass = Object.entries(classCounts).sort((a, b) => b[1] - a[1])[0];
      if (topClass && topClass[1] >= 2) {
        imageSelector = `img.${topClass[0]}`;
        matchedImages = allImages.filter((img) => img.classes.includes(topClass[0]));
      }
    } else {
      const parentSel = bestParent;
      // Look for a class shared by all images under that parent.
      const childClassCounts: Record<string, number> = {};
      const grouped = parentGroups.get(parentSel) ?? [];
      for (const img of grouped) {
        for (const cls of img.classes) {
          childClassCounts[cls] = (childClassCounts[cls] ?? 0) + 1;
        }
      }
      const sharedClass = Object.entries(childClassCounts).find(
        ([, count]) => count === bestCount,
      );

      if (sharedClass) {
        imageSelector = `${parentSel} img.${sharedClass[0]}`;
      } else {
        // We can't validate ">"-direct-child correctness without DOM access,
        // so fall back to descendant selector when the direct-child count
        // would be ambiguous.
        imageSelector = `${parentSel} img`;
      }
      matchedImages = allImages.filter((img) => img.parentSelector === parentSel);
    }
  }

  const firstImg = matchedImages[0];
  let exampleSrc = "";
  if (firstImg) {
    exampleSrc =
      firstImg.src ||
      firstImg.dataSrc ||
      firstImg.dataLazySrc ||
      firstImg.dataOriginal ||
      "";
  }

  const imageSamples: Array<Record<string, string>> = [];
  for (let i = 0; i < Math.min(matchedImages.length, MAX_IMAGE_SAMPLES); i++) {
    const img = matchedImages[i];
    if (!img) continue;
    const attrs: Record<string, string> = {};
    if (img.src) attrs["src"] = img.src.slice(0, 100);
    if (img.dataSrc) attrs["data-src"] = img.dataSrc.slice(0, 100);
    if (img.dataLazySrc) attrs["data-lazy-src"] = img.dataLazySrc.slice(0, 100);
    if (img.dataOriginal) attrs["data-original"] = img.dataOriginal.slice(0, 100);
    if (img.classes.length > 0) attrs["class"] = img.classes.join(" ");
    if (img.loading) attrs["loading"] = img.loading;
    attrs["parentTag"] = img.parentTag
      ? `${img.parentTag}${img.classes[0] ? "." + img.classes[0] : ""}`
      : "none";
    imageSamples.push(attrs);
  }

  const hasLazyImages = allImages.some(
    (i) => i.dataSrc || i.dataLazySrc || i.dataOriginal || i.loading === "lazy",
  );

  const contentOutline = serialized.content
    ? buildOutline(serialized.content)
    : "(no content container found)";

  return {
    title: serialized.title,
    url: serialized.url,
    viewport: `${serialized.viewport.width}x${serialized.viewport.height}`,
    imageSelector,
    imageCount: matchedImages.length,
    exampleSrc: exampleSrc.slice(0, 120),
    hasLazyImages,
    imageSamples,
    contentOutline,
  };
}

function buildOutline(root: SerializedContentNode): string {
  const lines: string[] = [];
  walk(root, 0, lines);
  return lines.join("\n");
}

function walk(node: SerializedContentNode, depth: number, lines: string[]): void {
  if (depth > MAX_OUTLINE_DEPTH || lines.length > MAX_OUTLINE_LINES) return;
  const tag = node.tag;
  if (["script", "style", "noscript", "svg", "iframe"].includes(tag)) return;

  let desc = tag;
  if (node.id) desc += `#${node.id}`;
  if (node.classes.length > 0) desc += "." + node.classes.slice(0, 2).join(".");

  if (tag === "img") {
    const src = node.src || node.dataSrc || "(no src)";
    desc += ` [src=${src.slice(0, 60)}]`;
    if (node.dataSrc) desc += ` [data-src]`;
  }

  const indent = "  ".repeat(depth);
  const children = node.children.filter(
    (c) => !["script", "style", "noscript", "svg", "iframe"].includes(c.tag),
  );

  if (children.length > 5) {
    lines.push(`${indent}${desc} (${children.length} children)`);
    for (let i = 0; i < Math.min(2, children.length); i++) {
      const child = children[i];
      if (child) walk(child, depth + 1, lines);
    }
    if (children.length > 2) {
      lines.push(`${indent}  ... ${children.length - 2} more similar elements`);
    }
  } else {
    lines.push(`${indent}${desc}`);
    for (const child of children) walk(child, depth + 1, lines);
  }
}
