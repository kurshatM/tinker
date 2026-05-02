import { Models } from "../shared/constants.js";
import { CLASSIFIER_SYSTEM_PROMPT } from "./prompts.js";

export async function getApiKey() {
  const { apiKey } = await browser.storage.local.get("apiKey");
  return apiKey;
}

export async function testApiKey(key) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: Models.SONNET,
      max_tokens: 5,
      messages: [{ role: "user", content: "Say hi" }],
    }),
  });

  if (response.ok) return { ok: true };
  if (response.status === 401) return { ok: false, error: "Invalid API key." };
  return { ok: false, error: `Could not connect (${response.status}). Try again.` };
}

export async function callClaudeAPI(systemPrompt, userContent, maxTokens = 16384, timeoutMs = 0, model = Models.OPUS) {
  const apiKey = await getApiKey();
  if (!apiKey) {
    throw new Error("No API key detected. Please add your key.");
  }

  const messages = [{
    role: "user",
    content: typeof userContent === "string" ? userContent : userContent,
  }];

  const body = {
    model,
    max_tokens: maxTokens,
    system: systemPrompt,
    messages,
  };

  console.log("[Tinker] API call — model:", model, "max_tokens:", maxTokens, "request size:", JSON.stringify(body).length);

  const fetchPromise = fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(body),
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

  const text = data.content.map((i) => i.text || "").join("");
  console.log("[Tinker] Raw response:", text);

  return text;
}

export async function classifyComplexity(prompt) {
  try {
    const result = await callClaudeAPI(
      CLASSIFIER_SYSTEM_PROMPT,
      prompt,
      10,
      5000,
      Models.SONNET
    );
    const word = result.trim().toUpperCase();
    console.log("[Tinker] Complexity:", word);
    return word === "COMPLEX" ? "COMPLEX" : "SIMPLE";
  } catch (err) {
    console.log("[Tinker] Classifier failed, defaulting to COMPLEX:", err.message);
    return "COMPLEX";
  }
}

export function getModelForComplexity(complexity) {
  return complexity === "SIMPLE" ? Models.SONNET : Models.OPUS;
}

export function getModelLabel(model) {
  if (model === Models.SONNET) return "Sonnet";
  if (model === Models.OPUS) return "Opus";
  return model;
}

export async function captureScreenshot() {
  const dataUrl = await browser.tabs.captureVisibleTab(null, { format: "png" });
  return dataUrl;
}
