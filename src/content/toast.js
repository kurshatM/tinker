import { Actions } from "../shared/constants.js";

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

function createToastHost() {
  removeConfirmToast();
  const host = document.createElement("div");
  host.setAttribute("data-pageforge-toast", "true");
  host.style.cssText = "position:fixed;top:20px;right:20px;z-index:2147483647;width:260px;";
  document.documentElement.appendChild(host);
  return host;
}

export function showConfirmToast() {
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
    browser.runtime.sendMessage({ action: Actions.USER_CONFIRM, confirmed: true });
  });

  shadow.querySelector(".pf-btn-no").addEventListener("click", () => {
    // Show feedback form instead of auto-retrying
    const paper = shadow.querySelector(".pf-paper");
    const buttons = shadow.querySelector(".pf-buttons");
    const question = shadow.querySelector(".pf-question");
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

    function submitFeedback(feedback) {
      browser.runtime.sendMessage({ action: Actions.RETRY_WITH_FEEDBACK, feedback });
      showFixingSpinner("Re-tinkering...");
    }

    retryBtn.addEventListener("click", () => {
      const text = input.value.trim();
      submitFeedback(text || "try a different approach");
    });

    skipBtn.addEventListener("click", () => {
      submitFeedback("try a different approach");
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const text = input.value.trim();
        submitFeedback(text || "try a different approach");
      }
    });
  });
}

export function showFixingSpinner(message) {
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

export function removeConfirmToast() {
  document.querySelectorAll("[data-pageforge-toast]").forEach((el) => el.remove());
}
