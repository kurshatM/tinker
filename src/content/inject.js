function forceLazyImages() {
  document.querySelectorAll("img").forEach(img => {
    const lazySrc = img.getAttribute("data-src")
      || img.getAttribute("data-lazy-src")
      || img.getAttribute("data-original");
    if (lazySrc && (!img.src || img.src === "" || img.src === location.href)) {
      img.src = lazySrc;
    }
    if (img.loading === "lazy") img.loading = "eager";
  });
}

export function injectMod(mod) {
  removeMod(mod.id);
  forceLazyImages();

  if (mod.css) {
    const style = document.createElement("style");
    style.setAttribute("data-pageforge-id", mod.id);
    style.textContent = mod.css;
    document.head.appendChild(style);
  }

  if (mod.js) {
    const script = document.createElement("script");
    script.setAttribute("data-pageforge-id", mod.id);
    script.textContent = mod.js;
    document.documentElement.appendChild(script);
  }
}

export function removeMod(modId) {
  document.querySelectorAll(`[data-pageforge-id="${modId}"]`).forEach(el => el.remove());
}
