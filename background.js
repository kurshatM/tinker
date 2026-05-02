const SYSTEM_PROMPT = `You are Tinker, a browser extension assistant. The user wants to modify a webpage's appearance or behavior. You are given a snapshot of the page's DOM structure and the user's request.

Generate code to accomplish the request. Return your response using these XML tags:
<CSS>your CSS code here</CSS>
<JS>your JavaScript code here</JS>

If no CSS is needed, return <CSS></CSS>. If no JS is needed, return <JS></JS>.

Rules:
- The CSS will be injected via a <style> tag
- The JS will be injected via a <script> tag into the page context
- Use specific selectors from the DOM snapshot — prefer IDs and unique class names
- The code must be self-contained and idempotent (safe to run multiple times)
- If the request is purely visual, prefer CSS-only solutions
- For interactive features (keyboard navigation, etc.), use JS
- Do not use alert() or confirm() — this runs silently
- Wrap JS in an IIFE to avoid polluting global scope
- IMPORTANT: Always handle lazy-loaded images by checking for data-src, data-lazy-src, data-original attributes and copying them to src. Set loading="eager" and remove lazy-loading classes.
- IMPORTANT: When selecting images or elements, be thorough — get ALL matching elements, not just the first one.
- For single-page apps and dynamically loaded content, use MutationObserver to handle elements added after initial load.

CRITICAL RULES FOR DYNAMIC/SPA WEBSITES:
- Twitter/X, YouTube, Facebook, Instagram, Reddit, and most modern web apps load content DYNAMICALLY after the initial page load.
- For these sites, you MUST use MutationObserver to watch for new elements being added to the DOM and apply modifications to them as they appear.
- A one-shot script that runs once will NOT work on these sites. Elements you target might not exist yet when your script runs.
- Pattern for SPA modifications:

(function() {
  function applyMod(root) {
    // Your modification logic here — apply to elements within root
    root.querySelectorAll('.target').forEach(function(el) { /* ... */ });
  }
  // Apply to existing content
  applyMod(document);
  // Watch for new content
  var observer = new MutationObserver(function(mutations) {
    for (var i = 0; i < mutations.length; i++) {
      for (var j = 0; j < mutations[i].addedNodes.length; j++) {
        var node = mutations[i].addedNodes[j];
        if (node.nodeType === 1) applyMod(node);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();

- For ADDING new UI elements (like buttons): find the correct container, create the element, insert it, and use MutationObserver to re-insert it if the SPA re-renders the container.
- Always check if your target element exists before modifying it: if (!el) return;`;

const VERIFICATION_SYSTEM_PROMPT = `You are Tinker's visual verification and diagnostic system. You are an expert web developer who can diagnose problems from screenshots.

You are given:
1. A screenshot of a webpage AFTER modifications were injected
2. The user's original request
3. The code that was injected
4. Runtime diagnostics from the page (broken images, JS errors, injection status, etc.)

VERIFICATION DECISION FRAMEWORK:

Step 1 — DID ANYTHING CHANGE?
Compare the screenshot to what a DEFAULT/UNMODIFIED version of this website would look like.
- If the page looks COMPLETELY UNCHANGED from the default site, this is a FAILURE. The code did not work. Mark as "fix."
- If pageforgeStylesApplied and pageforgeScriptsApplied are both 0 in the diagnostics, the code was not even injected. Mark as "fix."
- If the page has clearly been modified (different layout, colors changed, new elements visible, elements removed) → proceed to Step 2.

Step 2 — DOES THE CHANGE MATCH THE REQUEST?
Read the user's original request carefully. Then look at the screenshot:
- If the user asked to ADD something (a button, a feature, a UI element): Look for it in the screenshot. If you cannot see it, mark as "fix."
- If the user asked to REMOVE something: Check if it is gone. If it is still visible, mark as "fix."
- If the user asked to CHANGE something (colors, layout, style): Check if the change is actually visible. If elements look the same as default, mark as "fix."
- If the user asked to REARRANGE something: Check if the new layout matches the intent.

Step 3 — IS ANYTHING BROKEN?
Even if the main modification looks correct, check for collateral damage:
- Is text that should be readable now invisible or overlapping?
- Are images that should be visible now missing or broken?
- Has the modification accidentally hidden important page content?
- Are there obvious visual glitches (overlapping elements, cut-off text)?
If Step 3 finds issues → mark as "fix" and include the original modification PLUS fixes for the broken parts.

ONLY mark as "success" if: the modification is visible, matches the user's intent, AND no critical content is broken.

NEVER generate code that removes or undoes the existing modifications. Your fixes should be ADDITIONS or ADJUSTMENTS to the current code, not replacements that could revert working parts of the layout.

Use the RUNTIME DIAGNOSTICS to make informed decisions:
- If jsErrors is non-empty, the JS code has a bug — fix it.
- If brokenImages > 0, check unloadedLazyImages — if they match, the issue is lazy loading.
- If pageforgeScriptsPresent is 0, the injected code was somehow removed from the DOM.
- If pageforgeStylesApplied is 0 and the CSS was non-empty, CSS injection failed.

DIAGNOSTIC FIXES FOR COMMON ISSUES:

1. IMAGES NOT LOADING:
   - Usually lazy loading. Fix: Query ALL images, check every data-* attribute (dataset entries), copy the first valid URL to src, set loading="eager", remove lazy classes.
   - Images may have been removed from DOM by the code. Preserve original img elements.
   - Clone image elements and set src directly if event listeners prevent loading.

2. LAYOUT BROKEN:
   - Use !important on critical layout properties.
   - Check for conflicts with existing page styles.

3. NOTHING VISIBLE / BLANK PAGE:
   - display:none or visibility:hidden on a parent container.
   - JS error before rendering — wrap in try/catch.
   - Selector did not match any elements.

4. PARTIAL CONTENT:
   - querySelector instead of querySelectorAll — select ALL matching elements.
   - Selector too specific — broaden it.

5. SPA/DYNAMIC SITE (Twitter, YouTube, etc.):
   - Elements may not exist when script runs. Use MutationObserver.
   - Re-render may remove injected elements. Use MutationObserver to re-apply.

VISUAL COLOR/STYLE VERIFICATION:
- Look at ACTUAL rendered colors in the screenshot, not just the code.
- SVGs/images have baked-in colors. Use CSS filter or SVG fill/stroke manipulation.
- YouTube, Google, etc. use inline SVGs for logos — target path/fill directly or use CSS filters.

RULES FOR FIXES:
- Fixes must be COMPLETE — include ALL original functionality plus the fix.
- Always wrap JS in an IIFE: (function(){ ... })();
- For SPA sites, always include MutationObserver in fixes.
- Force-load images FIRST, then apply layout changes.

If the modifications look correct, respond with:
<STATUS>success</STATUS>
<NOTES>brief description of what looks correct</NOTES>

If something is wrong, respond with corrected COMPLETE code:
<STATUS>fix</STATUS>
<CSS>complete corrected CSS that preserves the existing layout intent</CSS>
<JS>complete corrected JS that preserves the existing functionality</JS>
<REASONING>diagnosis of what went wrong and what you changed to fix it</REASONING>`;

const SHARPENING_SYSTEM_PROMPT = `You are Tinker's visual sharpening system. You receive cropped screenshots of individual modified elements along with their computed styles.

Your job is to find visual polish issues — subtle problems that a verification pass might miss:
- Misaligned text or elements
- Inconsistent spacing or padding
- Font weight/size that doesn't match the surrounding page
- Colors that are slightly off from the intended design
- Border radius inconsistencies
- Box shadow or opacity issues
- Text truncation or overflow
- Poor contrast ratios

For each element, assess the severity:
- minor: Cosmetic nitpick, barely noticeable
- moderate: Noticeable visual inconsistency
- major: Clearly broken or ugly

Respond with:
<ISSUES>
<ISSUE severity="moderate|major" selector="CSS selector">
<FIX>CSS properties to fix the issue</FIX>
<REASON>Brief explanation</REASON>
</ISSUE>
...
</ISSUES>

If no moderate or major issues are found, respond with:
<ISSUES></ISSUES>

Only report moderate and major issues. Skip minor ones.`;

const CLASSIFIER_SYSTEM_PROMPT = `You are a task complexity classifier. Given a user's request to modify a webpage, classify it as SIMPLE or COMPLEX.

SIMPLE tasks: color changes, hiding/showing elements, font changes, spacing adjustments, basic CSS-only modifications, removing elements, changing text sizes, toggling visibility, changing backgrounds, borders, opacity, basic text changes.

COMPLEX tasks: rearranging page layout, creating interactive features (keyboard navigation, pagination, sliders), building new UI components, handling lazy-loaded content, creating readers/viewers, adding new functionality that requires significant JavaScript, multi-step DOM manipulation, creating overlays/modals.

Respond with ONLY the word SIMPLE or COMPLEX.`;

// ---- In-memory job state (survives popup close/reopen) ----
let activeJob = null;
let jobQueue = []; // Array of pending job descriptors

// ---- Persist/restore active job for refresh resilience ----
async function persistJobState() {
  if (!activeJob) {
    await browser.storage.local.remove("activeJob");
    return;
  }
  const { screenshot, ...jobWithoutScreenshot } = activeJob;
  await browser.storage.local.set({ activeJob: jobWithoutScreenshot });
}

async function restoreJobState() {
  const { activeJob: saved } = await browser.storage.local.get("activeJob");
  if (saved && saved.step && saved.step !== "done" && saved.step !== "error") {
    saved.screenshot = null;
    saved.aborted = false;
    if (saved.step === "generating" || saved.step === "injecting" ||
        saved.step === "screenshotting" || saved.step === "reviewing" ||
        saved.step === "correcting") {
      saved.step = "awaiting_confirm";
    }
    activeJob = saved;
    try {
      await browser.tabs.sendMessage(saved.tabId, { action: "showConfirmToast", modId: saved.modId });
    } catch {}
  } else {
    await browser.storage.local.remove("activeJob");
  }
}

restoreJobState();

// ---- Message listener ----
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "generate") {
    handleGenerate(message).then(sendResponse);
    return true;
  }

  if (message.action === "startJob") {
    const modId = `mod_${Date.now()}`;
    activeJob = {
      tabId: message.tabId,
      prompt: message.prompt,
      scope: message.scope,
      url: message.url,
      hostname: message.hostname,
      storageKey: message.storageKey,
      modId,
      step: "classifying",
      attempt: 1,
      css: "",
      js: "",
      screenshot: null,
      error: null,
      verificationNotes: null,
      existingPrompts: message.existingPrompts || [],
      model: null,
      aborted: false,
      modelOverride: message.modelOverride || "auto",
      modeOverride: message.modeOverride || "verified",
      sharpeningCount: 0
    };
    persistJobState();
    const currentJob = activeJob;
    runFeedbackLoop(message.domSnapshot).catch(err => {
      if (activeJob === currentJob && !currentJob.aborted) {
        currentJob.step = "error";
        currentJob.error = err.message;
        persistJobState();
      }
    });
    sendResponse({ ok: true, modId });
    return;
  }

  if (message.action === "getJobStatus") {
    if (!activeJob) {
      sendResponse({ active: false });
    } else {
      sendResponse({
        active: true,
        step: activeJob.step,
        attempt: activeJob.attempt,
        modId: activeJob.modId,
        screenshot: activeJob.screenshot,
        error: activeJob.error,
        prompt: activeJob.prompt,
        model: activeJob.model,
        scope: activeJob.scope,
        sharpeningCount: activeJob.sharpeningCount || 0
      });
    }
    return;
  }

  if (message.action === "userConfirm") {
    handleUserConfirm(message.confirmed).then(sendResponse);
    return true;
  }

  if (message.action === "retryWithFeedback") {
    handleRetryWithFeedback(message.feedback, message.tabId).then(sendResponse);
    return true;
  }

  if (message.action === "cancelJob") {
    handleCancelJob().then(sendResponse);
    return true;
  }

  // ---- Queue handlers ----
  if (message.action === "queueJob") {
    const item = {
      id: "q_" + Date.now(),
      prompt: message.prompt,
      scope: message.scope,
      storageKey: message.storageKey,
      url: message.url,
      hostname: message.hostname,
      tabId: message.tabId,
      modelOverride: message.modelOverride || "auto",
      modeOverride: message.modeOverride || "verified"
    };
    jobQueue.push(item);
    sendResponse({ ok: true, queueId: item.id });
    return;
  }

  if (message.action === "getQueue") {
    sendResponse({ queue: jobQueue });
    return;
  }

  if (message.action === "editQueueItem") {
    const item = jobQueue.find(q => q.id === message.id);
    if (item) item.prompt = message.prompt;
    sendResponse({ ok: true });
    return;
  }

  if (message.action === "removeQueueItem") {
    jobQueue = jobQueue.filter(q => q.id !== message.id);
    sendResponse({ ok: true });
    return;
  }
});

// ---- API call helpers ----

async function getApiKey() {
  const { apiKey } = await browser.storage.local.get("apiKey");
  return apiKey;
}

async function callClaudeAPI(systemPrompt, userContent, maxTokens = 16384, timeoutMs = 0, model = "claude-opus-4-6") {
  const apiKey = await getApiKey();
  if (!apiKey) {
    throw new Error("No API key detected. Please add your key.");
  }

  const messages = [{
    role: "user",
    content: typeof userContent === "string" ? userContent : userContent
  }];

  const body = {
    model,
    max_tokens: maxTokens,
    system: systemPrompt,
    messages
  };

  console.log("[Tinker] API call — model:", model, "max_tokens:", maxTokens, "request size:", JSON.stringify(body).length);

  const fetchPromise = fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify(body)
  });

  let response;
  if (timeoutMs > 0) {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("TIMEOUT")), timeoutMs)
    );
    response = await Promise.race([fetchPromise, timeoutPromise]);
  } else {
    response = await fetchPromise;
  }

  if (!response.ok) {
    const errBody = await response.text();
    if (response.status === 401) {
      throw new Error("Invalid API key. Please check your key.");
    } else if (response.status === 429) {
      throw new Error("Rate limited. Please wait a moment and try again.");
    } else if (response.status >= 500) {
      throw new Error("API is temporarily unavailable. Try again shortly.");
    }
    throw new Error("Something went wrong. Please try again.");
  }

  const data = await response.json();

  if (data.stop_reason === "max_tokens") {
    throw new Error("Claude's response was too long and got cut off. Try a simpler or more specific request.");
  }

  const text = data.content.map(i => i.text || "").join("");
  console.log("[Tinker] Raw response:", text);

  return text;
}

// ---- Complexity classifier ----

async function classifyComplexity(prompt) {
  try {
    const result = await callClaudeAPI(
      CLASSIFIER_SYSTEM_PROMPT,
      prompt,
      10,    // max_tokens — just one word
      5000,  // 5s timeout
      "claude-sonnet-4-20250514"
    );
    const word = result.trim().toUpperCase();
    console.log("[Tinker] Complexity:", word);
    return word === "COMPLEX" ? "COMPLEX" : "SIMPLE";
  } catch (err) {
    console.log("[Tinker] Classifier failed, defaulting to COMPLEX:", err.message);
    return "COMPLEX";
  }
}

function getModelForComplexity(complexity) {
  return complexity === "SIMPLE" ? "claude-sonnet-4-20250514" : "claude-opus-4-6";
}

function getModelLabel(model) {
  if (model === "claude-sonnet-4-20250514") return "Sonnet";
  if (model === "claude-opus-4-6") return "Opus";
  return model;
}

// ---- XML tag extraction helpers ----

function extractTag(text, tagName) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`);
  const m = text.match(re);
  return m ? m[1] : "";
}

function extractGeneration(text) {
  return {
    css: extractTag(text, "CSS"),
    js: extractTag(text, "JS")
  };
}

function extractVerification(text) {
  const status = extractTag(text, "STATUS").trim().toLowerCase();
  if (status === "fix") {
    return {
      status: "fix",
      css: extractTag(text, "CSS"),
      js: extractTag(text, "JS"),
      reasoning: extractTag(text, "REASONING")
    };
  }
  return {
    status: "success",
    notes: extractTag(text, "NOTES")
  };
}

// ---- Legacy generate handler (kept for compatibility) ----

async function handleGenerate({ prompt, domSnapshot, url, existingPrompts }) {
  try {
    let userMessage = `Page URL: ${url}\n\nDOM Snapshot:\n${domSnapshot}`;
    if (existingPrompts && existingPrompts.length > 0) {
      userMessage += `\n\nExisting modifications already applied to this page (for context):\n`;
      existingPrompts.forEach((p, i) => {
        userMessage += `${i + 1}. "${p}"\n`;
      });
    }
    userMessage += `\n\nUser request: ${prompt}`;

    const text = await callClaudeAPI(SYSTEM_PROMPT, userMessage);
    const result = extractGeneration(text);
    return { css: result.css, js: result.js };
  } catch (err) {
    return { error: err.message };
  }
}

// ---- Screenshot ----

async function captureScreenshot() {
  const dataUrl = await browser.tabs.captureVisibleTab(null, { format: "png" });
  return dataUrl;
}

// ---- Abort check helper ----

function checkAborted(job) {
  if (job.aborted) {
    throw new Error("ABORTED");
  }
}

// ---- Core feedback loop ----

async function runFeedbackLoop(domSnapshot) {
  const job = activeJob;
  if (!job) return;

  try {
    // Step 0: Determine model
    job.step = "classifying";
    persistJobState();
    checkAborted(job);

    let genModel;
    const override = job.modelOverride || "auto";
    if (override === "opus") {
      genModel = "claude-opus-4-6";
      console.log("[Tinker] Model forced: Opus");
    } else if (override === "sonnet") {
      genModel = "claude-sonnet-4-20250514";
      console.log("[Tinker] Model forced: Sonnet");
    } else {
      const complexity = await classifyComplexity(job.prompt);
      checkAborted(job);
      genModel = getModelForComplexity(complexity);
      console.log("[Tinker] Auto-classified:", complexity, "→", genModel);
    }

    job.model = genModel;

    // Show tinkering toast on the page (visible when popup is closed)
    try {
      await browser.tabs.sendMessage(job.tabId, { action: "showFixingSpinner", message: "Tinkering..." });
    } catch {}

    // Step 1: Generate code
    job.step = "generating";
    persistJobState();
    checkAborted(job);

    let userMessage = `Page URL: ${job.url}\n\nDOM Snapshot:\n${domSnapshot}`;
    if (job.existingPrompts.length > 0) {
      userMessage += `\n\nExisting modifications already applied (for context):\n`;
      job.existingPrompts.forEach((p, i) => {
        userMessage += `${i + 1}. "${p}"\n`;
      });
    }
    userMessage += `\n\nUser request: ${job.prompt}`;

    const genText = await callClaudeAPI(SYSTEM_PROMPT, userMessage, 16384, 0, genModel);
    checkAborted(job);

    const genResult = extractGeneration(genText);

    job.css = genResult.css;
    job.js = genResult.js;

    const mode = job.modeOverride || "verified";

    if (mode === "quick") {
      // Quick mode: inject and show toast immediately, skip verification
      job.step = "injecting";
      persistJobState();
      const mod = { id: job.modId, css: job.css, js: job.js };
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "inject", mod });
      } catch (err) {
        throw new Error("Could not inject into page. The tab may have been closed or navigated away.");
      }
      checkAborted(job);
      // Brief wait for render
      await new Promise(r => setTimeout(r, 500));
      try {
        job.screenshot = await captureScreenshot();
      } catch {}
      job.step = "awaiting_confirm";
      persistJobState();
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
      return;
    }

    // Verified and Perfected modes: run inject -> screenshot -> verify loop
    await injectAndVerifyLoop(job);

    // Perfected mode: run sharpening pass after verification, before showing toast
    if (mode === "perfected" && !job.aborted) {
      // Remove the toast that injectAndVerifyLoop showed — sharpening isn't done yet
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "removeConfirmToast" });
      } catch {}
      await runSharpeningPass(job);
      // Now show toast after sharpening is complete
      job.step = "awaiting_confirm";
      persistJobState();
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
    }
  } catch (err) {
    if (err.message === "ABORTED") return;
    job.step = "error";
    job.error = err.message;
    persistJobState();
  }
}

async function injectAndVerifyLoop(job) {
  const MAX_ATTEMPTS = 2;

  while (job.attempt <= MAX_ATTEMPTS) {
    checkAborted(job);

    // Step 2: Inject
    job.step = "injecting";
    persistJobState();
    const mod = { id: job.modId, css: job.css, js: job.js };

    try {
      await browser.tabs.sendMessage(job.tabId, { action: "inject", mod });
    } catch (err) {
      throw new Error("Could not inject into page. The tab may have been closed or navigated away.");
    }

    checkAborted(job);

    // Step 3: Wait for render
    job.step = "screenshotting";
    persistJobState();
    await new Promise(r => setTimeout(r, 1500));

    checkAborted(job);

    // Step 4: Capture screenshot
    let screenshotDataUrl;
    try {
      screenshotDataUrl = await captureScreenshot();
      job.screenshot = screenshotDataUrl;
    } catch (err) {
      job.step = "awaiting_confirm";
      persistJobState();
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
      return;
    }

    checkAborted(job);

    // Step 4.5: Gather runtime diagnostics
    let diagnostics = {};
    try {
      diagnostics = await browser.tabs.sendMessage(job.tabId, { action: "getDiagnostics" });
    } catch {}

    // Diagnostic shortcut: if no errors and code injected, skip verification on first attempt
    if (job.attempt === 1 &&
        diagnostics.jsErrors && diagnostics.jsErrors.length === 0 &&
        diagnostics.brokenImages === 0 &&
        (diagnostics.pageforgeStylesApplied > 0 || diagnostics.pageforgeScriptsApplied > 0)) {
      console.log("[Tinker] Diagnostics clean — skipping verification, going to user confirm");
      job.step = "awaiting_confirm";
      persistJobState();
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
      return;
    }

    // Step 5: Send to Claude for visual verification (Sonnet, 30s timeout)
    job.step = "reviewing";
    persistJobState();

    const base64 = screenshotDataUrl.replace(/^data:image\/png;base64,/, "");

    const diagnosticsText = `\n\nRuntime Diagnostics:\n- Broken images: ${diagnostics.brokenImages ?? "unknown"}/${diagnostics.totalImages ?? "unknown"}\n- JS errors: ${diagnostics.jsErrors && diagnostics.jsErrors.length > 0 ? diagnostics.jsErrors.join("; ") : "none"}\n- Tinker styles injected: ${diagnostics.pageforgeStylesApplied ?? "unknown"}\n- Tinker scripts injected: ${diagnostics.pageforgeScriptsApplied ?? "unknown"}\n- Tinker elements in DOM: ${diagnostics.pageforgeScriptsPresent ?? "unknown"}\n- Body scroll height: ${diagnostics.bodyHeight ?? "unknown"}px (viewport: ${diagnostics.viewportHeight ?? "unknown"}px)\n- Unloaded lazy images: ${diagnostics.unloadedLazyImages ?? "unknown"}`;

    const verifyContent = [
      {
        type: "image",
        source: { type: "base64", media_type: "image/png", data: base64 }
      },
      {
        type: "text",
        text: `USER'S ORIGINAL REQUEST: "${job.prompt}"\n\nEvaluate the screenshot above against this request FIRST. Does the page look different from the default site? Is the requested change visible?\n\nCode that was injected:\nCSS: ${job.css}\nJS: ${job.js}\n\nAttempt ${job.attempt} of ${MAX_ATTEMPTS}.${diagnosticsText}\n\nFollow the 3-step verification framework. Only mark as "success" if the change is visible, matches intent, and nothing critical is broken.`
      }
    ];

    let verifyResult;
    try {
      checkAborted(job);
      // Use Sonnet for verification — fast, cheaper, handles visual checks well
      const verifyText = await callClaudeAPI(VERIFICATION_SYSTEM_PROMPT, verifyContent, 4096, 30000, "claude-sonnet-4-20250514");
      checkAborted(job);
      verifyResult = extractVerification(verifyText);
    } catch (err) {
      if (err.message === "ABORTED") throw err;
      console.log("[Tinker] Verification skipped:", err.message);
      job.step = "awaiting_confirm";
      persistJobState();
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
      return;
    }

    if (verifyResult.status === "success" || job.attempt >= MAX_ATTEMPTS) {
      job.verificationNotes = verifyResult.notes || verifyResult.reasoning || null;
      job.step = "awaiting_confirm";
      persistJobState();

      if (verifyResult.status === "fix" && (verifyResult.css || verifyResult.js)) {
        job.css = verifyResult.css || job.css;
        job.js = verifyResult.js || job.js;
        const fixMod = { id: job.modId, css: job.css, js: job.js };
        try {
          await browser.tabs.sendMessage(job.tabId, { action: "inject", mod: fixMod });
        } catch {}
        await new Promise(r => setTimeout(r, 1000));
        try {
          job.screenshot = await captureScreenshot();
        } catch {}
      }

      try {
        await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
      } catch {}
      return;
    }

    if (verifyResult.status === "fix") {
      job.step = "correcting";
      job.css = verifyResult.css || job.css;
      job.js = verifyResult.js || job.js;
      job.attempt++;
      persistJobState();

      try {
        await browser.tabs.sendMessage(job.tabId, { action: "removeMod", modId: job.modId });
      } catch {}

      continue;
    }

    // Unknown status — treat as success
    job.step = "awaiting_confirm";
    persistJobState();
    try {
      await browser.tabs.sendMessage(job.tabId, { action: "showConfirmToast", modId: job.modId });
    } catch {}
    return;
  }
}

// ---- Sharpening pass (Perfected mode) ----

async function runSharpeningPass(job) {
  try {
    job.step = "sharpening";
    persistJobState();
    checkAborted(job);

    // Get modified elements from content script
    let elements = [];
    try {
      const resp = await browser.tabs.sendMessage(job.tabId, { action: "getModifiedElements", css: job.css });
      elements = resp.elements || [];
    } catch {
      console.log("[Tinker] Could not get modified elements for sharpening");
      return;
    }

    if (elements.length === 0) return;

    job.sharpeningCount = elements.length;
    persistJobState();
    checkAborted(job);

    // Take full screenshot
    let fullScreenshot;
    try {
      fullScreenshot = await captureScreenshot();
    } catch {
      console.log("[Tinker] Could not capture screenshot for sharpening");
      return;
    }

    // Crop element screenshots via content script canvas
    const crops = [];
    for (const el of elements) {
      checkAborted(job);
      try {
        const cropResp = await browser.tabs.sendMessage(job.tabId, {
          action: "cropElement",
          rect: el.rect,
          screenshotDataUrl: fullScreenshot
        });
        if (cropResp.croppedDataUrl) {
          crops.push({
            selector: el.selector,
            styles: el.styles,
            croppedDataUrl: cropResp.croppedDataUrl
          });
        }
      } catch {}
    }

    if (crops.length === 0) return;

    // Batch up to 4 crops per API call, max 3 calls
    const BATCH_SIZE = 4;
    const MAX_CALLS = 3;
    const allIssues = [];

    for (let i = 0; i < crops.length && i < BATCH_SIZE * MAX_CALLS; i += BATCH_SIZE) {
      checkAborted(job);
      const batch = crops.slice(i, i + BATCH_SIZE);

      const content = [];
      for (const crop of batch) {
        const base64 = crop.croppedDataUrl.replace(/^data:image\/png;base64,/, "");
        content.push({
          type: "image",
          source: { type: "base64", media_type: "image/png", data: base64 }
        });
        content.push({
          type: "text",
          text: `Element: ${crop.selector}\nComputed styles: ${crop.styles}`
        });
      }

      content.push({
        type: "text",
        text: `Original request: "${job.prompt}"\nReview these ${batch.length} element(s) for visual polish issues.`
      });

      try {
        const respText = await callClaudeAPI(SHARPENING_SYSTEM_PROMPT, content, 4096, 30000, "claude-sonnet-4-20250514");
        checkAborted(job);

        // Parse <ISSUE> tags
        const issueRegex = /<ISSUE\s+severity="(moderate|major)"\s+selector="([^"]+)">\s*<FIX>([\s\S]*?)<\/FIX>\s*<REASON>([\s\S]*?)<\/REASON>\s*<\/ISSUE>/g;
        let match;
        while ((match = issueRegex.exec(respText)) !== null) {
          allIssues.push({
            severity: match[1],
            selector: match[2],
            fix: match[3].trim(),
            reason: match[4].trim()
          });
        }
      } catch (err) {
        if (err.message === "ABORTED") throw err;
        console.log("[Tinker] Sharpening API call failed:", err.message);
      }
    }

    // Filter moderate/major and append fix CSS
    const fixes = allIssues.filter(i => i.severity === "moderate" || i.severity === "major");
    if (fixes.length > 0) {
      let fixCSS = "\n/* Tinker sharpening fixes */\n";
      for (const fix of fixes) {
        fixCSS += `${fix.selector} { ${fix.fix} }\n`;
      }
      job.css += fixCSS;

      // Re-inject with sharpening fixes
      const mod = { id: job.modId, css: job.css, js: job.js };
      try {
        await browser.tabs.sendMessage(job.tabId, { action: "inject", mod });
      } catch {}

      // Take final screenshot
      await new Promise(r => setTimeout(r, 1000));
      try {
        job.screenshot = await captureScreenshot();
      } catch {}
    }

    console.log("[Tinker] Sharpening complete:", fixes.length, "fixes applied");
  } catch (err) {
    if (err.message === "ABORTED") throw err;
    console.log("[Tinker] Sharpening pass error:", err.message);
    // Don't leave step stuck — caller will set awaiting_confirm
  }
  // Always clear the sharpening step — caller handles what comes next
  job.step = "sharpening_done";
}

// ---- Queue processing ----

async function processNextInQueue() {
  if (jobQueue.length === 0 || activeJob) return;

  const next = jobQueue.shift();
  console.log("[Tinker] Starting queued job:", next.prompt);

  // Get a fresh DOM snapshot
  let domSnapshot = "";
  try {
    const resp = await browser.tabs.sendMessage(next.tabId, { action: "getSnapshot" });
    domSnapshot = resp.snapshot;
  } catch {
    console.log("[Tinker] Could not get snapshot for queued job, skipping");
    processNextInQueue(); // Try the next one
    return;
  }

  // Gather existing prompts
  const keys = [
    `mods::${next.hostname}`,
    `mods::${next.url}`
  ];
  const stored = await browser.storage.local.get(keys);
  const existingPrompts = [];
  for (const key of keys) {
    for (const mod of (stored[key] || [])) {
      if (mod.enabled) existingPrompts.push(mod.prompt);
    }
  }

  const modId = `mod_${Date.now()}`;
  activeJob = {
    tabId: next.tabId,
    prompt: next.prompt,
    scope: next.scope,
    url: next.url,
    hostname: next.hostname,
    storageKey: next.storageKey,
    modId,
    step: "classifying",
    attempt: 1,
    css: "",
    js: "",
    screenshot: null,
    error: null,
    verificationNotes: null,
    existingPrompts,
    model: null,
    aborted: false,
    modelOverride: next.modelOverride || "auto",
    modeOverride: next.modeOverride || "verified",
    sharpeningCount: 0
  };
  persistJobState();

  const currentJob = activeJob;
  runFeedbackLoop(domSnapshot).catch(err => {
    if (activeJob === currentJob && !currentJob.aborted) {
      currentJob.step = "error";
      currentJob.error = err.message;
      persistJobState();
    }
  });
}

// ---- User confirmation ----

async function handleUserConfirm(confirmed) {
  if (!activeJob) return { ok: false, error: "No active job" };

  if (confirmed) {
    const mod = {
      id: activeJob.modId,
      prompt: activeJob.prompt,
      css: activeJob.css,
      js: activeJob.js,
      enabled: true,
      scope: activeJob.scope,
      createdAt: Date.now(),
      screenshot: activeJob.screenshot,
      verificationNotes: activeJob.verificationNotes,
      attempts: activeJob.attempt
    };

    const storageKey = activeJob.storageKey;
    console.log("[Tinker] Saving mod:", mod.id, "to key:", storageKey);
    const existing = await browser.storage.local.get(storageKey);
    const mods = existing[storageKey] || [];
    mods.push(mod);
    await browser.storage.local.set({ [storageKey]: mods });
    console.log("[Tinker] Save complete");

    try {
      await browser.tabs.sendMessage(activeJob.tabId, { action: "removeConfirmToast" });
    } catch {}

    activeJob.step = "done";
    activeJob = null;
    await browser.storage.local.remove("activeJob");

    // Auto-start next queued job
    processNextInQueue();

    return { ok: true };
  } else {
    try {
      await browser.tabs.sendMessage(activeJob.tabId, { action: "removeConfirmToast" });
    } catch {}
    activeJob.step = "review_requested";
    persistJobState();
    return { ok: true };
  }
}

// ---- Retry with user feedback ----
// Cancels the current job and starts a brand new one with combined prompt.

async function handleRetryWithFeedback(feedback, senderTabId) {
  const oldJob = activeJob;
  const tabId = oldJob ? oldJob.tabId : senderTabId;
  const originalPrompt = oldJob ? oldJob.prompt : "";
  const scope = oldJob ? oldJob.scope : "page";
  const url = oldJob ? oldJob.url : "";
  const hostname = oldJob ? oldJob.hostname : "";
  const storageKey = oldJob ? oldJob.storageKey : "";
  const existingPrompts = oldJob ? oldJob.existingPrompts : [];
  const modelOverride = oldJob ? oldJob.modelOverride : "auto";
  const modeOverride = oldJob ? oldJob.modeOverride : "verified";

  // Abort and clean up the old job
  if (oldJob) {
    oldJob.aborted = true;
    try {
      await browser.tabs.sendMessage(tabId, { action: "removeMod", modId: oldJob.modId });
    } catch {}
    try {
      await browser.tabs.sendMessage(tabId, { action: "removeConfirmToast" });
    } catch {}
  }

  // Show re-tinkering spinner
  try {
    await browser.tabs.sendMessage(tabId, { action: "showFixingSpinner", message: "Re-tinkering..." });
  } catch {}

  // Get a fresh DOM snapshot
  let domSnapshot = "";
  try {
    const resp = await browser.tabs.sendMessage(tabId, { action: "getSnapshot" });
    domSnapshot = resp.snapshot;
  } catch {}

  // Combine original prompt with feedback
  const combinedPrompt = `${originalPrompt}, ${feedback}`;

  // Start a brand new job
  const modId = `mod_${Date.now()}`;
  activeJob = {
    tabId,
    prompt: combinedPrompt,
    scope,
    url,
    hostname,
    storageKey,
    modId,
    step: "classifying",
    attempt: 1,
    css: "",
    js: "",
    screenshot: null,
    error: null,
    verificationNotes: null,
    existingPrompts,
    model: null,
    aborted: false,
    modelOverride,
    modeOverride,
    sharpeningCount: 0
  };
  persistJobState();

  const currentJob = activeJob;
  runFeedbackLoop(domSnapshot).catch(err => {
    // Only set error on this specific job, not a newer one
    if (activeJob === currentJob && !currentJob.aborted) {
      currentJob.step = "error";
      currentJob.error = err.message;
      persistJobState();
    }
  });

  return { ok: true, modId };
}

// ---- Cancel job ----

async function handleCancelJob() {
  if (!activeJob) return { ok: true };

  activeJob.aborted = true;

  try {
    await browser.tabs.sendMessage(activeJob.tabId, { action: "removeMod", modId: activeJob.modId });
  } catch {}
  try {
    await browser.tabs.sendMessage(activeJob.tabId, { action: "removeConfirmToast" });
  } catch {}

  activeJob = null;
  await browser.storage.local.remove("activeJob");
  return { ok: true };
}
