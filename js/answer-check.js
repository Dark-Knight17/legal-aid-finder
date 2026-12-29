// Checks each answer against the directory before the visitor sees it. The agents are told to use
// only the directory, but a model can still answer from memory, with offices and numbers that do
// not exist. This does not depend on the model: a bad answer is replaced with the directory's own.
import { Directory } from "./directory.js";
import { PhoneLinks } from "./phone-links.js";

/**
 * Replaces an answer that names an office the directory does not have.
 */
export class AnswerCheck {
  /**
   * A street address, such as "No. 11, Kaura Namoda Street" or "Plot 1089".
   */
  static ADDRESS = /\b(?:Plot\s+\d+\w*|(?:No\.?\s*)?\d+[\w/-]*,?\s+(?:[A-Z][\w'’.-]*\s+){1,4}(?:Street|St|Road|Rd|Crescent|Close|Avenue|Way|Drive|Lane)\b)/g;

  /**
   * Words that show an answer names an office.
   */
  static OFFICE = /\b(?:Secretariat|High Court|Street|Road|Crescent|Avenue|Complex|Plot)\b/;

  /**
   * Words that show a complaint about something bought, which another provider handles.
   */
  static CONSUMER = /\b(?:refund\w*|fake (?:product|phone|goods|drugs?)|faulty|defective|overcharg\w*|warranty|sold me|bad (?:product|service)|seller|vendor|shop(?:keeper)?|loan ?apps?|lending app)\b/i;

  /**
   * Words that show abuse at home or sexual violence, which other providers handle. Someone beaten
   * by the police is not meant here.
   */
  static VIOLENCE = /\b(?:domestic (?:violence|abuse)|rap(?:e|ed|ing|ist)|molest\w*|defil\w*|incest|sexual(?:ly)? \w+|child abuse|dsva|naptip|abusive (?:\w+ )?(?:husband|wife|partner|relationship|home|marriage)|(?:husband|wife|spouse|partner|boyfriend|girlfriend|fianc[eé]e?|ex|father|mother|step-?(?:father|mother)|uncle|aunt|brother|sister|in-?laws?|oga|madam) (?:(?!(?:was|were|got|been|being) (?!\w+ing\b))[\w']+ ){0,4}(?:beat\w*|slap\w*|hit\w*|kick\w*|punch\w*|chok\w*|strangl\w*|abus\w+|threat\w*|hurts|attack\w*|burn\w*|kill\w*|rape\w*|touch\w*)|(?:beat\w*|slap\w*|hit|kicked|punched|choked|abused|threatened|hurt|attacked) (?:[\w']+ ){0,3}by (?:[\w']+ ){0,2}(?:husband|wife|spouse|partner|boyfriend|girlfriend|ex|father|mother|uncle|relatives?|in-?laws?))\b/i;

  /**
   * A sentence, or words in brackets, that say someone answered a number when it was called.
   */
  static CLAIM = /\s*\((?!no one|nobody)[^()]*\banswered\b[^()]*\)|(?:(?<=[.!?:;]\s)|(?<=\n)|^)(?!no one|nobody)[^.!?\n()]*\b(?:someone|was|were|been|it) (?:\w+ )?answered\b[^.!?\n()]*(?:[.!?]|$)/gim;
  static DAY = /\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/;

  /**
   * Common words that are also the names of small places, so they are not read as places.
   */
  static NOT_PLACES = new Set(["song", "bade", "bali", "dass", "epe", "ido", "ika", "ini", "isa", "isu", "ire", "jos", "lau", "obi", "oju", "ose", "oye", "tai", "awe", "ado", "abi", "apa", "asa", "vi", "ph", "edu", "ila", "iwo"]);

  /**
   * Watch the chat.
   *
   * :param engine: The runtime's engine, whose trace reports each tool result.
   * :param directory: The loaded Directory.
   * :param isCut: Tells from a finish reason and a text whether an answer broke off.
   */
  constructor(engine, directory, isCut) {
    this.isCut = isCut;
    this.finishReason = "stop";
    this.engine = engine;
    this.directory = directory;
    this.lookedUp = false;
    this.addresses = directory.offices.map((o) => AnswerCheck.words(o.address)).join(" | ");
    engine.trace?.addEventListener?.("event", ({ detail }) => {
      if (detail.kind === "tool_result" && detail.tool === "website_find_legal_help") {
        this.lookedUp = true;
      }
      if (detail.kind === "model_call" && detail.phase === "end" && detail.status !== "error") {
        this.finishReason = detail.finishReason;
      }
    });
    this.messages = document.querySelector("#ns-msgs");
    document.querySelector("#ns-newchat").addEventListener("click", () => {
      this.lookedUp = false;
    });
    const bar = document.querySelector("#agent-app .ns-inputbar");
    // This runs when the turn ends, before the browser draws the answer.
    new MutationObserver(() => {
      if (bar.dataset.turnActive === "false") {
        this.check();
      }
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /**
   * Write a text as lower-case words, to compare addresses.
   *
   * :param text: The text.
   * :return: The words, with single spaces.
   */
  static words(text) {
    return text.toLowerCase().replace(/[’']/g, "").replace(/\bno\.?\s*(?=\d)/g, "").replace(/\brd\b/g, "road").replace(/\bst\b/g, "street")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  /**
   * Tell whether an answer names a number, an address or an office that did not come from the
   * directory.
   *
   * :param text: The answer's text.
   * :param lookedUp: Whether an agent has read the directory's offices in this chat.
   * :return: True when the answer must be replaced.
   */
  isUnsafe(text, lookedUp) {
    if (PhoneLinks.hasUnknown(text, this.directory.numbers)) {
      return true;
    }
    if (!lookedUp && AnswerCheck.OFFICE.test(text)) {
      return true;
    }
    return [...text.matchAll(AnswerCheck.ADDRESS)].some((m) => !this.addresses.includes(AnswerCheck.words(m[0])));
  }

  /**
   * Check the newest answer, and anything drawn with it, and replace it when it is unsafe.
   */
  check() {
    const answer = [];
    let node = this.messages.lastElementChild;
    while (node && !node.classList.contains("user")) {
      if (!node.matches(".ns-consent, .ns-linker, .ns-turn-status, .cut-notice, .directory-answer")) {
        answer.unshift(node);
      }
      node = node.previousElementSibling;
    }
    // With no message from the visitor above it, this is only the greeting.
    const text = answer.map((x) => x.innerText).join("\n");
    // The runtime's own error messages start with a warning sign. ChatManners replaces those.
    if (node && !text.startsWith("⚠️")) {
      this.fixClaims(answer);
    }
    if (!node || !answer.length || text.startsWith("⚠️") || !(this.isCut(this.finishReason, text) || this.isUnsafe(text, this.lookedUp))) {
      return;
    }
    const asked = [...this.messages.querySelectorAll(".ns-msg.user")].map((x) => x.textContent).reverse();
    const replacement = this.directoryAnswer(asked);
    answer[0].before(replacement);
    answer.forEach((x) => x.remove());
    // A note under the removed answer has nothing left to explain.
    while (replacement.nextElementSibling?.matches(".cut-notice")) {
      replacement.nextElementSibling.remove();
    }
    // The agents must not build their next answer on the one we removed.
    const last = this.engine.history?.at(-1);
    if (last?.role === "assistant") {
      last.content = replacement.innerText;
    }
  }

  /**
   * Take out each claim that someone answered a number, unless our own calls bear it out, and put
   * the right day on one that is true. The model has made such claims up.
   *
   * :param text: The text to correct.
   * :param before: The answer's text above it, where the number may stand.
   * :param directory: The loaded Directory.
   * :return: The corrected text.
   */
  static trueClaims(text, before, directory) {
    return text.replace(AnswerCheck.CLAIM, (claim, ...rest) => {
      const above = before + text.slice(0, rest.at(-2));
      const [phone] = claim.match(PhoneLinks.PATTERN) || [...above.matchAll(PhoneLinks.PATTERN)].map((m) => m[0]).slice(-1);
      if (!phone || !directory.answered(phone.replace(/\D/g, ""))) {
        return "";
      }
      return claim.replace(AnswerCheck.DAY, directory.calledOn(phone.replace(/\D/g, "")));
    }).replace(/(\S) {2,}/g, "$1 ");
  }

  /**
   * Correct such claims in an answer on the page.
   *
   * :param answer: The answer's elements.
   */
  fixClaims(answer) {
    let before = "";
    for (const part of answer) {
      const blocks = [...part.querySelectorAll("p, li")].filter((x) => !x.querySelector("p, li"));
      for (const block of blocks.length ? blocks : [part]) {
        const text = block.textContent;
        const right = AnswerCheck.trueClaims(text, before, this.directory);
        if (right !== text) {
          block.textContent = right.trim();
          block.hidden = !right.trim();
        }
        before += `${text}\n`;
      }
    }
  }

  /**
   * Find the state the visitor named, from their newest message back.
   *
   * :param asked: The visitor's messages, newest first.
   * :return: The state's name, or null when none is clear.
   */
  stateOf(asked) {
    for (const text of asked) {
      const words = Directory.normal(text).split(" ").filter((w) => !AnswerCheck.NOT_PLACES.has(w));
      const state = this.directory.resolvePlace(words.join(" "));
      if (typeof state === "string") {
        return state;
      }
    }
    return null;
  }

  /**
   * The kind of problem the visitor's words show, when it changes who to call.
   *
   * :param asked: The visitor's messages, newest first.
   * :return: A problem id, or "" for any problem.
   */
  static problemOf(asked) {
    if (asked.some((text) => AnswerCheck.VIOLENCE.test(text))) {
      return "violence";
    }
    return AnswerCheck.CONSUMER.test(asked[0] || "") ? "consumer" : "";
  }

  /**
   * The directory's own answer, in place of one that was removed.
   *
   * :param asked: The visitor's messages, newest first.
   * :return: The message element.
   */
  directoryAnswer(asked) {
    const box = document.createElement("div");
    box.className = "ns-msg bot directory-answer";
    box.append(AnswerCheck.line("p", "The AI's answer was cut short or had details we do not hold, so we removed it. This comes straight from the directory instead."), ...this.offices(asked));
    return box;
  }

  /**
   * Make an element that holds a text.
   *
   * :param tag: The tag name.
   * :param text: The text.
   * :return: The element.
   */
  static line(tag, text) {
    return Object.assign(document.createElement(tag), { textContent: text });
  }

  /**
   * Who to call, straight from the data.
   *
   * :param asked: The visitor's messages, newest first.
   * :return: The elements to show.
   */
  offices(asked) {
    const out = [AnswerCheck.line("p", this.directory.emergency.text)];
    const add = (tag, text) => out.push(AnswerCheck.line(tag, text));
    const state = this.stateOf(asked);
    const problem = AnswerCheck.problemOf(asked);
    if (state) {
      const found = this.directory.findHelp(state, problem);
      add("strong", `Free legal help in ${found.state}`);
      for (const helper of found.helpers) {
        const office = helper.offices.find((o) => o.phones.length) || helper.offices[0];
        const [line] = helper.national_lines;
        if (!Directory.canCall(helper)) {
          continue;
        }
        const phones = [...new Set([...(office?.phones || []), ...(line?.phones || [])])].slice(0, 3).join(" or ");
        add("p", `${helper.provider}: ${phones}${line?.hours ? ` (${phones === line.phones[0] ? "" : `${line.phones[0]}: `}${line.hours.replace(/^Open/, "open")})` : ""}. ${office ? `${office.address}.` : helper.no_office_note} ${helper.who_can_use_it}`);
      }
      add("p", "Call before you travel. This directory has no private lawyers.");
    } else {
      add("strong", "Lines you can call from any state");
      for (const provider of this.directory.nationalLines(problem).filter((p) => p.lines.length)) {
        add("p", `${Directory.nameWithPlace(provider)}: ${provider.lines[0].phones.map(Directory.spaced).join(" or ")}. ${provider.who}`);
      }
      add("p", "Tell me your state for the nearest office, or choose it at the top of the page.");
    }
    return out;
  }
}
