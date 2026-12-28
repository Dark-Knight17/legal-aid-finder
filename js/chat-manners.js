// Small manners the challenge runtime's chat does not have: plain words while it works, a note when
// it is slow, an answer that opens at its start, and a useful reply when the AI cannot answer.
// Civic Library uses the same file.

/**
 * Watches the chat and tidies each turn.
 */
export class ChatManners {
  /**
   * How long a turn may take before the page says that it is still working, in milliseconds.
   */
  static SLOW_MS = 12000;

  /**
   * Watch the chat.
   *
   * :param fallback: Gives what the site itself can offer when the AI fails: a function (asked) of
   *   the visitor's messages, newest first, that gives a list of elements.
   */
  constructor(fallback) {
    this.fallback = fallback;
    this.messages = document.querySelector("#ns-msgs");
    this.bar = document.querySelector("#agent-app .ns-inputbar");
    this.input = document.querySelector("#ns-input");
    this.send = document.querySelector("#ns-send");
    this.input.setAttribute("aria-label", "Your question");
    this.input.placeholder = "Type your question";
    // This runs after the runtime's own changes and before the browser draws them.
    new MutationObserver(this.onTurn.bind(this)).observe(this.bar, { attributes: true, attributeFilter: ["data-turn-active"] });
    new MutationObserver(this.onMessage.bind(this)).observe(this.messages, { childList: true });
  }

  /**
   * Set the words for a turn that starts or ends.
   */
  onTurn() {
    const active = this.bar.dataset.turnActive === "true";
    this.input.placeholder = active ? "Add a detail" : "Type your question";
    this.send.textContent = active ? "Add" : "Send";
    clearTimeout(this.timer);
    this.slow?.remove();
    if (active) {
      this.timer = setTimeout(this.saySlow.bind(this), ChatManners.SLOW_MS);
      return;
    }
    this.explainTrouble();
    // The runtime scrolls to the end of the answer in the next frame. Reading starts at the top.
    requestAnimationFrame(() => requestAnimationFrame(this.showStart.bind(this)));
  }

  /**
   * Say that a slow turn is still going. A consent card waits for the visitor, so it is not slow.
   */
  saySlow() {
    if (this.messages.querySelector(".ns-consent-actions")) {
      this.timer = setTimeout(this.saySlow.bind(this), ChatManners.SLOW_MS);
      return;
    }
    this.slow = Object.assign(document.createElement("p"), { className: "slow-note", textContent: "Still working. The free AI can take half a minute when it is busy." });
    this.slow.setAttribute("role", "status");
    this.messages.append(this.slow);
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  /**
   * Take the token estimate off a new consent card. It means nothing to a visitor who pays nothing.
   */
  onMessage() {
    for (const line of this.messages.querySelectorAll(".ns-consent-sub")) {
      const plain = line.textContent.split(" · est. ")[0];
      if (plain !== line.textContent) {
        line.textContent = plain;
      }
    }
  }

  /**
   * Scroll the newest question to the top, so its answer is read from the start.
   */
  showStart() {
    const question = [...this.messages.querySelectorAll(".ns-msg.user")].pop();
    if (question && this.bar.dataset.turnActive !== "true") {
      this.messages.scrollTop += question.getBoundingClientRect().top - this.messages.getBoundingClientRect().top - 10;
    }
  }

  /**
   * Turn the runtime's error message into plain words, what the site itself can offer, and a
   * button that asks again.
   */
  explainTrouble() {
    const bubble = this.messages.lastElementChild;
    const asked = [...this.messages.querySelectorAll(".ns-msg.user")].map((x) => x.textContent).reverse();
    if (!asked.length || !bubble?.matches(".ns-msg.bot") || !bubble.textContent.startsWith("⚠️")) {
      return;
    }
    const { text, retry } = ChatManners.trouble(bubble.textContent);
    bubble.classList.add("trouble");
    bubble.setAttribute("role", "status");
    bubble.replaceChildren(Object.assign(document.createElement("p"), { textContent: text }), ...this.fallback(asked));
    if (retry) {
      const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Ask again" });
      again.addEventListener("click", () => {
        again.remove();
        ChatManners.ask(asked[0]);
      });
      bubble.append(again);
    }
  }

  /**
   * Say what went wrong with the visitor's own AI provider, with the provider's own reason, because
   * only that tells a mistyped key from a blocked key or a model the key cannot use.
   *
   * :param message: The runtime's error message.
   * :return: The words, and whether asking again can help. Null for this site's own free AI.
   */
  static ownProviderTrouble(message) {
    const [, host, status, reason = ""] = message.match(/The AI provider at (\S+) .*?\(HTTP (\d+)\)\.(?:.*It said: "(.*)")?/s) || [];
    if (!host || host.endsWith(".workers.dev")) {
      return null;
    }
    const code = Number(status);
    const said = reason ? ` It said: "${reason}"` : "";
    const where = "under \"How this assistant works\", in AI model settings";
    if (code === 429) {
      return { text: `Your own AI provider, ${host}, says your key has reached its limit.${said} Wait a minute, or choose another model ${where}.`, retry: true };
    }
    if (code >= 500) {
      return { text: `Your own AI provider, ${host}, is busy or unavailable. Try again in a moment.`, retry: true };
    }
    if (code === 404 || (/\bmodel\b/i.test(reason) && !/\bkey\b/i.test(reason))) {
      return { text: `Your own AI provider, ${host}, could not use the chosen model.${said} Choose another model ${where}.`, retry: true };
    }
    if (code === 401 || code === 403 || /\bkey\b/i.test(reason)) {
      return { text: `Your own AI provider, ${host}, did not accept your key.${said} Check the key ${where}.`, retry: true };
    }
    return { text: `Your own AI provider, ${host}, refused the question.${said}`, retry: true };
  }

  /**
   * Say in plain words what went wrong.
   *
   * :param message: The runtime's error message.
   * :return: The words, and whether asking again can help.
   */
  static trouble(message) {
    if (/used all \d+ of its steps/i.test(message)) {
      return { text: "This question took too many steps. Try a shorter one.", retry: false };
    }
    if (/did not finish within|deadline|time limit|timed? ?out/i.test(message)) {
      return { text: "This question took too long, so it was stopped. Ask again. If you use your own AI key, choose a faster model under \"How this assistant works\".", retry: true };
    }
    const own = ChatManners.ownProviderTrouble(message);
    if (own) {
      return own;
    }
    if (/allowance/i.test(message)) {
      return { text: "Today's free AI answers are used up. They start again tomorrow, or you can add your own key under \"How this assistant works\".", retry: false };
    }
    if (/lot of questions/i.test(message)) {
      return { text: "That was a lot of questions in one minute. Wait a minute, then ask again.", retry: true };
    }
    if (/busy|overloaded|\b(?:429|503)\b/i.test(message)) {
      return { text: "The free AI is very busy, so it could not answer.", retry: true };
    }
    if (/\b(?:401|403)\b|api key/i.test(message)) {
      return { text: "The AI provider did not accept the key. Check it under \"How this assistant works\".", retry: true };
    }
    if (/reach|connect|network|fetch|cors|offline/i.test(message)) {
      return { text: "The AI could not be reached, so there is no answer yet. Check your connection.", retry: true };
    }
    return { text: "Something went wrong, so there is no answer yet.", retry: true };
  }

  /**
   * Send a question as if the visitor had typed it.
   *
   * :param question: The question.
   */
  static ask(question) {
    const input = document.querySelector("#ns-input");
    input.value = question;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#ns-send").click();
    input.focus();
  }
}
