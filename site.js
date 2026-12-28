// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// Every action on this site only reads, so no action needs the confirmation dialog, and
// this file does not import the page script.
import { Directory } from "./js/directory.js";
import { PhoneLinks } from "./js/phone-links.js";
import { ChatManners } from "./js/chat-manners.js";
import { AgentSteps } from "./js/agent-steps.js";
import { ModelChoice } from "./js/model-choice.js";
import { AnswerCheck } from "./js/answer-check.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = "Which state are you in, and what happened? I'll tell you who to call. I'm not a lawyer. If someone is in danger now, call 112 first.";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {};

  /**
   * How long the assistant may take to load before the page says why, in milliseconds.
   */
  static SLOW_MS = 8000;
  static SLOW_WORDS = "Still loading. Your connection may be slow. You can use the finder above now.";

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    const slow = setTimeout(AssistantMount.saySlow, AssistantMount.SLOW_MS);
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const directory = await Directory.load();
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      status.classList.toggle("quiet", !needsKey);
      document.querySelector("#agent-app").toggleAttribute("data-needs-key", needsKey);
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it below, under \"How this assistant works\"."
        : "Assistant ready.";
      if (!needsKey) {
        AssistantMount.greet();
        StarterQuestions.show(booted.engine);
      }
      AnswerNotice.watch(booted.engine);
      new AgentSteps();
      new ModelChoice();
      AssistantMount.renameUnsaved();
      AssistantMount.check = new AnswerCheck(booted.engine, directory, AnswerNotice.isCut);
      new ChatManners((asked) => AssistantMount.check.offices(asked));
      PhoneLinks.watch(document.querySelector("#agent-app"), directory.numbers);
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.classList.remove("quiet");
      status.textContent = "The assistant could not load. Reload the page to try again.";
      document.querySelector("#agent-app").hidden = true;
      console.error("Assistant startup failed", error);
      return null;
    } finally {
      clearTimeout(slow);
    }
  }

  /**
   * On a slow connection, say so and name what works in the meantime.
   */
  static saySlow() {
    for (const place of document.querySelectorAll("#chat-loading, #assistant-status")) {
      place.textContent = AssistantMount.SLOW_WORDS;
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Call the settings' empty entry "Not saved" instead of "Custom / unsaved". The runtime
   * redraws the list when a setup is saved or deleted, so this renames it each time.
   */
  static renameUnsaved() {
    const list = document.querySelector("#ns-profile");
    if (!list) {
      return;
    }
    const rename = () => {
      const blank = list.querySelector('option[value=""]');
      if (blank && blank.textContent !== "Not saved") {
        blank.textContent = "Not saved";
      }
    };
    rename();
    new MutationObserver(rename).observe(list, { childList: true });
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   allows the call when this returns nothing.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    // This site has no irreversible action, so there are no details to add.
    return {};
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

/**
 * Offers the network's sample questions as buttons under the greeting. styles.css hides them
 * once the visitor has sent a message, and New chat brings them back.
 */
export class StarterQuestions {
  /**
   * How many of the manifest's sample_queries to offer.
   */
  static COUNT = 4;

  /**
   * Add the buttons above the message box.
   *
   * :param engine: The runtime's engine, whose manifest lists the sample questions.
   */
  static show(engine) {
    const questions = engine.top?.manifest?.networks?.[0]?.sample_queries || [];
    const bar = document.querySelector("#agent-app .ns-inputbar");
    if (!bar || !questions.length) {
      return;
    }
    const group = document.createElement("div");
    group.className = "starters";
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", "starters-label");
    group.append(Object.assign(document.createElement("p"), { id: "starters-label", textContent: "Or try one of these" }));
    for (const question of questions.slice(0, StarterQuestions.COUNT)) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = question;
      button.addEventListener("click", ChatManners.ask.bind(ChatManners, question));
      group.append(button);
    }
    bar.before(group);
  }
}

/**
 * Says when an answer stopped early, because half an answer can mislead. A model can stop at
 * its length limit, at a provider's filter, or when the connection drops.
 */
export class AnswerNotice {
  /**
   * The finish reasons of a model reply that ended by itself.
   */
  static COMPLETE = new Set(["stop", "tool_calls"]);
  static TEXT = "This answer stopped early, so part of it is missing. Choose your state at the top of the page to see every office, or ask again.";

  /**
   * Check each answer when its turn ends.
   *
   * :param engine: The runtime's engine, whose trace reports each model reply.
   */
  static watch(engine) {
    const bar = document.querySelector("#agent-app .ns-inputbar");
    if (!bar || !engine.trace?.addEventListener) {
      return;
    }
    let last;
    engine.trace.addEventListener("event", (event) => {
      if (event.detail.kind === "model_call" && event.detail.phase === "end") {
        last = event.detail;
      }
    });
    new MutationObserver(() => {
      const answer = [...document.querySelectorAll("#ns-msgs > .ns-msg.bot")].pop();
      if (bar.dataset.turnActive === "false" && last && answer) {
        if (last.status !== "error" && !answer.classList.contains("directory-answer") && AnswerNotice.isCut(last.finishReason, answer.textContent)) {
          AnswerNotice.add(answer, AnswerNotice.TEXT);
        }
        last = undefined;
      }
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /**
   * Tell whether an answer stopped early: the model said so, or the text ends inside a quote or a sentence.
   *
   * :param finishReason: The finish reason of the last model reply.
   * :param text: The answer's text.
   * :return: True when part of it is missing.
   */
  static isCut(finishReason, text) {
    const quotes = (text.match(/["“”]/g) || []).length;
    return !AnswerNotice.COMPLETE.has(finishReason)
      || (quotes % 2 === 1 && /[\w,;]\s*$/.test(text))
      || /(?:[,;:]|\s(?:or|and|the|an?|to|of|on|at|in|for|with|by|call))\s*$/i.test(text);
  }

  /**
   * Put a notice under an answer.
   *
   * :param answer: The answer's chat bubble.
   * :param text: The notice.
   */
  static add(answer, text) {
    const note = document.createElement("p");
    note.className = "cut-notice";
    note.setAttribute("role", "status");
    note.textContent = text;
    answer.after(note);
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
