(() => {
  // ---- Global error catcher (must be first) ----
  const pageforgeErrors = [];
  window.addEventListener("error", (e) => {
    pageforgeErrors.push(`${e.message} at ${e.filename}:${e.lineno}`);
  });

  // ---- DOM Snapshot (compact — targets <300 tokens) ----
  function getDomSnapshot() {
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
        const topClass = Object.entries(classCounts)
          .sort((a, b) => b[1] - a[1])[0];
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
        const sharedClass = Object.entries(childClasses)
          .find(([, count]) => count === bestCount);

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
      exampleSrc = firstImg.src
        || firstImg.dataset.src
        || firstImg.dataset.lazySrc
        || firstImg.dataset.original
        || "";
    }

    const keyIds = [];
    for (const el of document.querySelectorAll("[id]")) {
      const tag = el.tagName.toLowerCase();
      if (["main", "article", "section", "nav", "header", "footer", "div"].includes(tag)) {
        keyIds.push(`${tag}#${el.id}`);
        if (keyIds.length >= 5) break;
      }
    }

    return JSON.stringify({
      title: document.title,
      url: location.href,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      imageSelector,
      imageCount: matchedImages.length,
      exampleSrc: exampleSrc.slice(0, 120),
      hasLazyImages: allImgs.some(i => i.dataset.src || i.dataset.lazySrc || i.dataset.original || i.loading === "lazy"),
      keyElements: keyIds
    });
  }

  function buildSelector(el) {
    if (el.id) return `#${el.id}`;
    const tag = el.tagName.toLowerCase();
    const cls = Array.from(el.classList).slice(0, 2).join(".");
    if (cls) return `${tag}.${cls}`;
    const parent = el.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(c => c.tagName === el.tagName);
      if (siblings.length === 1) return tag;
      const idx = siblings.indexOf(el) + 1;
      return `${tag}:nth-of-type(${idx})`;
    }
    return tag;
  }

  // ---- Runtime Diagnostics ----
  function gatherDiagnostics() {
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

  // ---- Injection ----
  function injectMod(mod) {
    removeMod(mod.id);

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

  function removeMod(modId) {
    document.querySelectorAll(`[data-pageforge-id="${modId}"]`).forEach(el => el.remove());
  }

  // ---- Film-reel themed toast styles (Shadow DOM isolated, orange side bars with sprocket holes) ----
  const TOAST_STYLES = `
    @import url('https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,200..800&display=swap');
    * { margin: 0; padding: 0; box-sizing: border-box; }

    .pf-scroll {
      font-family: "Newsreader", Georgia, serif;
      display: flex; flex-direction: row; align-items: stretch;
      animation: pf-unfurl 250ms cubic-bezier(0.23,1,0.32,1) forwards;
      overflow: hidden;
    }
    @keyframes pf-unfurl {
      from { max-width: 0; opacity: 0; }
      to { max-width: 320px; opacity: 1; }
    }

    .pf-rod {
      width: 12px; flex-shrink: 0;
      position: relative;
      background: #D44B2C;
      overflow: hidden;
    }
    .pf-rod::after {
      content: "";
      position: absolute;
      top: 0; left: 0; right: 0; bottom: 0;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12'%3E%3Crect x='3' y='2' width='6' height='5' rx='1.5' fill='%23BF3F22'/%3E%3C/svg%3E");
      background-repeat: repeat-y;
      background-size: 12px 12px;
    }
    .pf-rod-bar,
    .pf-rod-cap { display: none; }
    .pf-rod-left { margin-right: 0; }
    .pf-rod-right { margin-left: 0; }

    .pf-paper {
      flex: 1; min-width: 0;
      background: #FAF8F5;
      border-top: 2px solid #B5ADA3;
      border-bottom: 2px solid #B5ADA3;
      padding: 12px 16px;
      color: #1A1816;
      font-size: 13px;
    }

    .pf-question {
      font-family: "Newsreader", Georgia, serif;
      font-size: 15px;
      font-weight: 200;
      margin-bottom: 10px;
      color: #1A1816;
    }

    .pf-buttons {
      display: flex; gap: 10px; justify-content: center;
    }
    .pf-btn {
      width: 34px; height: 34px; border: none; border-radius: 3px;
      cursor: pointer; font-size: 16px;
      display: flex; align-items: center; justify-content: center;
      transition: opacity 0.15s;
    }
    .pf-btn:hover { opacity: 0.8; }
    .pf-btn-yes { background: #5B8C5A; color: #fff; }
    .pf-btn-no { background: #A63D2F; color: #fff; }

    .pf-feedback-area { margin-top: 10px; }
    .pf-input {
      width: 100%; padding: 6px 0;
      border: none; border-bottom: 2px solid #B5ADA3;
      background: transparent; color: #1A1816;
      font-family: inherit; font-size: 12px; outline: none;
      transition: border-color 0.2s;
    }
    .pf-input:focus { border-bottom-color: #D44B2C; }
    .pf-input::placeholder { color: #B5ADA3; font-style: italic; }

    .pf-form-btns {
      display: flex; gap: 8px; margin-top: 8px; justify-content: flex-end;
    }
    .pf-submit {
      padding: 5px 12px; border: none; border-radius: 2px;
      background: #D44B2C; color: #fff; font-size: 11px;
      font-weight: 600; cursor: pointer; transition: opacity 0.15s;
    }
    .pf-submit:hover { opacity: 0.85; }
    .pf-cancel-btn {
      padding: 5px 12px; border: 1px solid #EDE9E2; border-radius: 2px;
      background: transparent; color: #6B635B; font-size: 11px;
      cursor: pointer; transition: all 0.15s;
    }
    .pf-cancel-btn:hover { border-color: #A63D2F; color: #A63D2F; }

    .pf-spinner-wrap {
      position: relative;
    }
    .pf-dismiss {
      position: absolute; top: -8px; right: -8px;
      width: 18px; height: 18px; border: none; border-radius: 50%;
      background: #B5ADA3; color: #fff; font-size: 12px; line-height: 1;
      cursor: pointer; display: flex; align-items: center; justify-content: center;
      transition: background 0.15s;
    }
    .pf-dismiss:hover { background: #A63D2F; }
    .pf-spinner {
      display: flex; align-items: center; gap: 8px; justify-content: center;
    }
    .pf-spinner-dot {
      width: 8px; height: 8px; border-radius: 50%;
      background: #D44B2C; animation: pf-pulse 1s ease-in-out infinite;
    }
    @keyframes pf-pulse {
      0%,100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.7); }
    }
    .pf-spinner-text { color: #6B635B; font-size: 12px; }
  `;

  function buildScrollHTML(innerContent) {
    return `
      <style>${TOAST_STYLES}</style>
      <div class="pf-scroll">
        <div class="pf-rod pf-rod-left"></div>
        <div class="pf-paper">
          ${innerContent}
        </div>
        <div class="pf-rod pf-rod-right"></div>
      </div>
    `;
  }

  // ---- Toast: host element ----
  function createToastHost() {
    removeConfirmToast();
    const host = document.createElement("div");
    host.setAttribute("data-pageforge-toast", "true");
    host.style.cssText = "position:fixed;top:20px;right:20px;z-index:2147483647;width:260px;";
    document.documentElement.appendChild(host);
    return host;
  }

  // ---- Confirm Toast ----
  function showConfirmToast() {
    const host = createToastHost();
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = buildScrollHTML(`
      <div class="pf-question">Does this look right?</div>
      <div class="pf-buttons">
        <button class="pf-btn pf-btn-yes" title="Looks good">&#10003;</button>
        <button class="pf-btn pf-btn-no" title="Needs changes">&#10007;</button>
      </div>
    `);

    shadow.querySelector(".pf-btn-yes").addEventListener("click", () => {
      browser.runtime.sendMessage({ action: "userConfirm", confirmed: true });
    });

    shadow.querySelector(".pf-btn-no").addEventListener("click", () => {
      // Auto-retry with the same prompt — no feedback form
      browser.runtime.sendMessage({ action: "retryWithFeedback", feedback: "try a different approach" });
      showFixingSpinner("Re-tinkering...");
    });
  }

  // ---- Tinkering Spinner (shown on page when popup is closed during active job) ----
  function showFixingSpinner(message) {
    const host = createToastHost();
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = buildScrollHTML(`
      <div class="pf-spinner-wrap">
        <button class="pf-dismiss" title="Dismiss">&times;</button>
        <div class="pf-spinner">
          <div class="pf-spinner-dot"></div>
          <span class="pf-spinner-text">${message || "Tinkering..."}</span>
        </div>
      </div>
    `);

    shadow.querySelector(".pf-dismiss").addEventListener("click", () => {
      removeConfirmToast();
    });
  }

  function removeConfirmToast() {
    document.querySelectorAll("[data-pageforge-toast]").forEach(el => el.remove());
  }

  // ---- Persistence: load mods on page load ----
  async function loadPersistedMods() {
    const hostname = location.hostname;
    const fullUrl = location.href;

    const domainKey = `mods::${hostname}`;
    const pageKey = `mods::${fullUrl}`;

    const stored = await browser.storage.local.get([domainKey, pageKey]);
    const domainMods = stored[domainKey] || [];
    const pageMods = stored[pageKey] || [];

    const allMods = [...domainMods, ...pageMods];
    console.log("[Tinker] Loading persisted mods:", allMods.length);
    for (const mod of allMods) {
      if (mod.enabled) {
        injectMod(mod);
      }
    }
  }

  loadPersistedMods();

  // ---- Message listener ----
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "getSnapshot") {
      sendResponse({ snapshot: getDomSnapshot() });
      return;
    }

    if (message.action === "getDiagnostics") {
      sendResponse(gatherDiagnostics());
      return;
    }

    if (message.action === "inject") {
      injectMod(message.mod);
      sendResponse({ ok: true });
      return;
    }

    if (message.action === "removeMod") {
      removeMod(message.modId);
      sendResponse({ ok: true });
      return;
    }

    if (message.action === "getModifiedElements") {
      const css = message.css || "";
      const selectorSet = new Set();
      // Parse selectors from CSS rules
      const ruleRegex = /([^{}]+)\{[^}]*\}/g;
      let ruleMatch;
      while ((ruleMatch = ruleRegex.exec(css)) !== null) {
        const selectorGroup = ruleMatch[1].trim();
        // Split comma-separated selectors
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
            break; // one element per selector
          }
        } catch {}
      }
      sendResponse({ elements });
      return;
    }

    if (message.action === "cropElement") {
      const { rect, screenshotDataUrl } = message;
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
        sendResponse({ croppedDataUrl: canvas.toDataURL("image/png") });
      };
      img.onerror = () => {
        sendResponse({ croppedDataUrl: null });
      };
      img.src = screenshotDataUrl;
      return true; // async response
    }

    if (message.action === "showConfirmToast") {
      showConfirmToast();
      sendResponse({ ok: true });
      return;
    }

    if (message.action === "showFixingSpinner") {
      showFixingSpinner(message.message);
      sendResponse({ ok: true });
      return;
    }

    if (message.action === "removeConfirmToast") {
      removeConfirmToast();
      sendResponse({ ok: true });
      return;
    }
  });
})();
