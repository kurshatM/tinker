export function getDomSnapshot() {
  const allImgs = Array.from(document.querySelectorAll("img"));
  let imageSelector = "img";
  let matchedImages = allImgs;

  if (allImgs.length > 1) {
    const parentGroups = new Map();
    for (const img of allImgs) {
      const parent = img.parentElement;
      if (!parent) continue;
      if (!parentGroups.has(parent)) parentGroups.set(parent, []);
      parentGroups.get(parent).push(img);
    }

    let bestParent = null;
    let bestCount = 0;
    for (const [parent, imgs] of parentGroups) {
      if (imgs.length > bestCount) {
        bestCount = imgs.length;
        bestParent = parent;
      }
    }

    if (!bestParent || bestCount < 2) {
      const classCounts = {};
      for (const img of allImgs) {
        for (const cls of img.classList) {
          classCounts[cls] = (classCounts[cls] || 0) + 1;
        }
      }
      const topClass = Object.entries(classCounts).sort((a, b) => b[1] - a[1])[0];
      if (topClass && topClass[1] >= 2) {
        imageSelector = `img.${topClass[0]}`;
        matchedImages = Array.from(document.querySelectorAll(imageSelector));
      }
    } else {
      const parentSel = buildSelector(bestParent);
      const childClasses = {};
      for (const img of parentGroups.get(bestParent)) {
        for (const cls of img.classList) {
          childClasses[cls] = (childClasses[cls] || 0) + 1;
        }
      }
      const sharedClass = Object.entries(childClasses).find(([, count]) => count === bestCount);

      if (sharedClass) {
        imageSelector = `${parentSel} img.${sharedClass[0]}`;
      } else {
        imageSelector = `${parentSel} > img`;
        if (document.querySelectorAll(imageSelector).length < bestCount) {
          imageSelector = `${parentSel} img`;
        }
      }
      matchedImages = Array.from(document.querySelectorAll(imageSelector));
    }
  }

  const firstImg = matchedImages[0];
  let exampleSrc = "";
  if (firstImg) {
    exampleSrc =
      firstImg.src ||
      firstImg.dataset.src ||
      firstImg.dataset.lazySrc ||
      firstImg.dataset.original ||
      "";
  }

  // Build a real HTML outline of the content area so Claude understands the structure
  const contentOutline = getContentOutline();

  // Sample the first few images with their actual attributes
  const imageSamples = [];
  for (let i = 0; i < Math.min(matchedImages.length, 3); i++) {
    const img = matchedImages[i];
    const attrs = {};
    if (img.src) attrs.src = img.src.slice(0, 100);
    if (img.dataset.src) attrs["data-src"] = img.dataset.src.slice(0, 100);
    if (img.dataset.lazySrc) attrs["data-lazy-src"] = img.dataset.lazySrc.slice(0, 100);
    if (img.dataset.original) attrs["data-original"] = img.dataset.original.slice(0, 100);
    if (img.className) attrs.class = img.className;
    if (img.loading) attrs.loading = img.loading;
    const parent = img.parentElement;
    attrs.parentTag = parent ? parent.tagName.toLowerCase() + (parent.className ? "." + parent.className.split(" ")[0] : "") : "none";
    imageSamples.push(attrs);
  }

  return JSON.stringify({
    title: document.title,
    url: location.href,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    imageSelector,
    imageCount: matchedImages.length,
    exampleSrc: exampleSrc.slice(0, 120),
    hasLazyImages: allImgs.some(
      (i) => i.dataset.src || i.dataset.lazySrc || i.dataset.original || i.loading === "lazy"
    ),
    imageSamples,
    contentOutline,
  });
}

/**
 * Build a compact HTML outline of the main content area.
 * Shows the actual tag/class/id structure so Claude knows what selectors to use.
 */
function getContentOutline() {
  // Find the main content container
  const content = document.querySelector(
    ".entry-content, .post-content, .article-content, article, main, #content, .content"
  );
  if (!content) return "(no content container found)";

  const lines = [];
  function walk(el, depth) {
    if (depth > 4 || lines.length > 40) return;
    const tag = el.tagName.toLowerCase();

    // Skip invisible and irrelevant elements
    if (["script", "style", "noscript", "svg", "iframe"].includes(tag)) return;

    let desc = tag;
    if (el.id) desc += "#" + el.id;
    if (el.className && typeof el.className === "string") {
      desc += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    }

    // For images, show key attributes
    if (tag === "img") {
      const src = el.src || el.dataset.src || el.dataset.lazySrc || "(no src)";
      desc += ` [src=${src.slice(0, 60)}]`;
      if (el.dataset.src) desc += ` [data-src]`;
    }

    const indent = "  ".repeat(depth);
    const childEls = Array.from(el.children).filter(
      (c) => !["script", "style", "noscript", "svg", "iframe"].includes(c.tagName.toLowerCase())
    );

    // Collapse repeated siblings (e.g., 20 <p><img></p> blocks)
    if (childEls.length > 5) {
      const tagCounts = {};
      for (const c of childEls) {
        const k = c.tagName.toLowerCase();
        tagCounts[k] = (tagCounts[k] || 0) + 1;
      }
      lines.push(`${indent}${desc} (${childEls.length} children)`);
      // Show first 2 children fully, then summarize
      for (let i = 0; i < Math.min(2, childEls.length); i++) {
        walk(childEls[i], depth + 1);
      }
      if (childEls.length > 2) {
        lines.push(`${indent}  ... ${childEls.length - 2} more similar elements`);
      }
    } else {
      lines.push(`${indent}${desc}`);
      for (const c of childEls) {
        walk(c, depth + 1);
      }
    }
  }

  walk(content, 0);
  return lines.join("\n");
}

export function buildSelector(el) {
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const cls = Array.from(el.classList).slice(0, 2).join(".");
  if (cls) return `${tag}.${cls}`;
  const parent = el.parentElement;
  if (parent) {
    const siblings = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
    if (siblings.length === 1) return tag;
    const idx = siblings.indexOf(el) + 1;
    return `${tag}:nth-of-type(${idx})`;
  }
  return tag;
}
