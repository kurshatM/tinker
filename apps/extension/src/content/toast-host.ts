// Bridge between the message handlers and the in-page Svelte toast/spinner
// components mounted into the overlay shadow root.
//
// For Layer 8, we keep the toast rendering as a thin imperative shim that
// matches v1's content/toast.js API surface. Layer 9 (UI ports) replaces it
// with Svelte components mounted into the same shadow root. The interface
// here doesn't change between the two passes. Nodes are built with
// createElement/textContent, never innerHTML (AMO flags HTML strings).

import { BackgroundActions, type IMessageBus } from "@tinker/core";

export interface ToastHostDeps {
  /** The shadow root the overlay UI mounts into. */
  root: ShadowRoot;
  /** Used to send UserConfirm / RetryWithFeedback back to the background. */
  bus: IMessageBus;
}

const TOAST_STYLES = `
@import url('https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,200..800&display=swap');
* { margin: 0; padding: 0; box-sizing: border-box; }

.pf-host {
  position: fixed; top: 20px; right: 20px; width: 260px;
  pointer-events: auto; z-index: 2147483647;
}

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
  background: #D44B2C;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12'%3E%3Crect x='3' y='2' width='6' height='5' rx='1.5' fill='%23BF3F22'/%3E%3C/svg%3E");
  background-repeat: repeat-y;
  background-size: 12px 12px;
}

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
  font-size: 15px; font-weight: 200;
  margin-bottom: 10px; color: #1A1816;
}

.pf-buttons { display: flex; gap: 10px; justify-content: center; }
.pf-btn {
  width: 34px; height: 34px; border: none; border-radius: 3px;
  cursor: pointer; font-size: 16px;
  display: flex; align-items: center; justify-content: center;
  transition: opacity 0.15s;
}
.pf-btn:hover { opacity: 0.8; }
.pf-btn-yes { background: #5B8C5A; color: #fff; }
.pf-btn-no  { background: #A63D2F; color: #fff; }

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

.pf-form-btns { display: flex; gap: 8px; margin-top: 8px; justify-content: flex-end; }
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

.pf-spinner-wrap { position: relative; }
.pf-dismiss {
  position: absolute; top: -8px; right: -8px;
  width: 18px; height: 18px; border: none; border-radius: 50%;
  background: #B5ADA3; color: #fff; font-size: 12px; line-height: 1;
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: background 0.15s;
}
.pf-dismiss:hover { background: #A63D2F; }
.pf-spinner { display: flex; align-items: center; gap: 8px; justify-content: center; }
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

const STYLE_ID = "pf-toast-styles";
const HOST_CLASS = "pf-host";

function ensureStyles(root: ShadowRoot) {
  if (root.querySelector(`#${STYLE_ID}`)) return;
  const styleEl = document.createElement("style");
  styleEl.id = STYLE_ID;
  styleEl.textContent = TOAST_STYLES;
  root.appendChild(styleEl);
}

function clearHost(root: ShadowRoot) {
  root.querySelectorAll(`.${HOST_CLASS}`).forEach((el) => el.remove());
}

function createHost(root: ShadowRoot): HTMLElement {
  ensureStyles(root);
  clearHost(root);
  const host = document.createElement("div");
  host.className = HOST_CLASS;
  root.appendChild(host);
  return host;
}

/** createElement with a class name and, optionally, text set via textContent. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The scroll frame every toast sits in: rod, paper holding `content`, rod. */
function buildScroll(...content: Node[]): HTMLElement {
  const paper = el("div", "pf-paper");
  paper.append(...content);
  const scroll = el("div", "pf-scroll");
  scroll.append(el("div", "pf-rod"), paper, el("div", "pf-rod"));
  return scroll;
}

export function createToastHost(deps: ToastHostDeps) {
  const { root, bus } = deps;
  return {
    showConfirm(_modId: string, message?: string) {
      const host = createHost(root);
      const yes = el("button", "pf-btn pf-btn-yes", "\u2713"); // ✓
      yes.title = "Looks good";
      const no = el("button", "pf-btn pf-btn-no", "\u2717"); // ✗
      no.title = "Needs changes";
      const buttons = el("div", "pf-buttons");
      buttons.append(yes, no);
      host.appendChild(
        buildScroll(
          el("div", "pf-question", "Does this look right?"),
          ...(message ? [el("div", "pf-policy-note", message.slice(0, 900))] : []),
          buttons,
        ),
      );

      yes.addEventListener("click", () => {
        void bus.sendToBackground({
          action: BackgroundActions.UserConfirm,
          confirmed: true,
        });
      });
      no.addEventListener("click", () => {
        renderFeedbackForm(host, bus);
      });
    },
    showSpinner(message: string) {
      const host = createHost(root);
      const dismiss = el("button", "pf-dismiss", "\u00d7"); // ×
      dismiss.title = "Dismiss";
      dismiss.addEventListener("click", () => clearHost(root));
      const spinner = el("div", "pf-spinner");
      // The message is set as text, so it is never parsed as HTML.
      spinner.append(
        el("div", "pf-spinner-dot"),
        el("span", "pf-spinner-text", message || "Tinkering..."),
      );
      const wrap = el("div", "pf-spinner-wrap");
      wrap.append(dismiss, spinner);
      host.appendChild(buildScroll(wrap));
    },
    remove() {
      clearHost(root);
    },
  };
}

function renderFeedbackForm(host: HTMLElement, bus: IMessageBus) {
  const paper = host.querySelector(".pf-paper");
  const question = host.querySelector(".pf-question");
  const buttons = host.querySelector(".pf-buttons");
  if (!paper || !question || !buttons) return;
  if (host.querySelector(".pf-feedback-area")) return; // idempotent on double-click "No"

  question.textContent = "What should change?";
  buttons.remove();

  const feedbackArea = document.createElement("div");
  feedbackArea.className = "pf-feedback-area";

  const input = document.createElement("input");
  input.className = "pf-input";
  input.type = "text";
  input.placeholder = "e.g. make the text bigger, different color...";

  const formBtns = document.createElement("div");
  formBtns.className = "pf-form-btns";

  const skipBtn = document.createElement("button");
  skipBtn.className = "pf-cancel-btn";
  skipBtn.textContent = "Skip";

  const retryBtn = document.createElement("button");
  retryBtn.className = "pf-submit";
  retryBtn.textContent = "Retry";

  formBtns.appendChild(skipBtn);
  formBtns.appendChild(retryBtn);
  feedbackArea.appendChild(input);
  feedbackArea.appendChild(formBtns);
  paper.appendChild(feedbackArea);
  input.focus();

  function submit(text: string) {
    void bus.sendToBackground({
      action: BackgroundActions.RetryWithFeedback,
      feedback: text || "try a different approach",
      tabId: 0,
    });
  }

  retryBtn.addEventListener("click", () => submit(input.value.trim()));
  skipBtn.addEventListener("click", () => submit(""));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submit(input.value.trim());
  });
}
