import { pageforgeErrors } from "./main.js";

export function gatherDiagnostics() {
  const allImgs = Array.from(document.querySelectorAll("img"));
  const brokenImages = allImgs.filter(img => !img.complete || img.naturalWidth === 0).length;
  const unloadedLazyImages = document.querySelectorAll(
    "img[data-src], img[data-lazy-src], img[data-original]"
  ).length;

  return {
    brokenImages,
    totalImages: allImgs.length,
    jsErrors: pageforgeErrors.slice(-10),
    pageforgeScriptsPresent: document.querySelectorAll("[data-pageforge-id]").length,
    pageforgeStylesApplied: document.querySelectorAll("style[data-pageforge-id]").length,
    pageforgeScriptsApplied: document.querySelectorAll("script[data-pageforge-id]").length,
    bodyHeight: document.body.scrollHeight,
    viewportHeight: window.innerHeight,
    unloadedLazyImages
  };
}

export function getModifiedElements(css) {
  const selectorSet = new Set();
  const ruleRegex = /([^{}]+)\{[^}]*\}/g;
  let ruleMatch;
  while ((ruleMatch = ruleRegex.exec(css)) !== null) {
    const selectorGroup = ruleMatch[1].trim();
    for (const sel of selectorGroup.split(",")) {
      const trimmed = sel.trim();
      if (trimmed && !trimmed.startsWith("/*") && !trimmed.startsWith("@")) {
        selectorSet.add(trimmed);
      }
    }
  }

  const elements = [];
  for (const selector of selectorSet) {
    try {
      const els = document.querySelectorAll(selector);
      for (const el of els) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const computed = window.getComputedStyle(el);
        const styles = `font-size:${computed.fontSize}; color:${computed.color}; background:${computed.backgroundColor}; padding:${computed.padding}; margin:${computed.margin}; border:${computed.border}; border-radius:${computed.borderRadius}`;
        elements.push({
          selector,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          styles
        });
        break;
      }
    } catch (err) {
      console.debug("[Tinker] Invalid selector:", selector, err?.message);
    }
  }
  return elements;
}

export function cropElement(rect, screenshotDataUrl) {
  return new Promise((resolve) => {
    if (!screenshotDataUrl?.startsWith("data:image/png;base64,")) {
      resolve(null);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const cropX = Math.round(rect.x * dpr);
      const cropY = Math.round(rect.y * dpr);
      const cropW = Math.round(rect.width * dpr);
      const cropH = Math.round(rect.height * dpr);
      canvas.width = cropW;
      canvas.height = cropH;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(null);
    img.src = screenshotDataUrl;
  });
}
