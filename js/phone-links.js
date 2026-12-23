// Checks the phone numbers in the assistant's answers against the directory. Civic Library has
// a copy of this file, for the answers this site gives it.

/**
 * Checks and links the phone numbers the assistant writes. A number the directory holds becomes
 * a link that calls it. Any other number is marked, because a wrong digit can cost someone in
 * trouble the one call they have.
 */
export class PhoneLinks {
  /**
   * A Nigerian mobile or toll-free number, with or without spaces, or one of the short codes.
   * "Section 112" is not a phone number.
   */
  static PATTERN = /(?<![\d₦,.]|[Ss]ections? )(?:(?:\+?234[\s-]?|0)[789]\d{2}(?:[\s-]?\d){7}|\b6472\b|\b112\b)(?!\d|,\d)/g;

  /**
   * Write a number the way the directory holds it.
   *
   * :param text: A number as written, such as "+234 805 989 0539".
   * :return: The number, such as "08059890539".
   */
  static normal(text) {
    const digits = text.replace(/\D/g, "");
    return digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
  }

  /**
   * Check the numbers in bot messages now and whenever the chat changes.
   *
   * :param root: The assistant's container.
   * :param numbers: The Set of numbers the directory holds.
   * :param ready: Gives a promise that settles when the Set is complete.
   */
  static watch(root, numbers, ready = async () => {}) {
    let queued = false;
    const run = async () => {
      await ready();
      queued = false;
      // Wait for the whole answer: a number still being written is not a wrong number.
      if (root.querySelector('.ns-inputbar[data-turn-active="true"]')) {
        return;
      }
      for (const message of root.querySelectorAll(".ns-msg.bot")) {
        PhoneLinks.link(message, numbers);
      }
    };
    new MutationObserver(() => {
      if (!queued) {
        queued = true;
        setTimeout(run, 200);
      }
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /**
   * Split a text at its phone numbers.
   *
   * :param text: The text.
   * :param numbers: The Set of numbers the directory holds.
   * :return: The parts, each with text and, for a phone number, number and known.
   */
  static parts(text, numbers) {
    const parts = [];
    let end = 0;
    for (const match of text.matchAll(PhoneLinks.PATTERN)) {
      const number = PhoneLinks.normal(match[0]);
      if (number.length < 11 && !numbers.has(number)) {
        // A short number that is not a known short code is not a phone number.
        continue;
      }
      parts.push({ text: text.slice(end, match.index) }, { text: match[0], number, known: numbers.has(number) });
      end = match.index + match[0].length;
    }
    parts.push({ text: text.slice(end) });
    return parts.filter((part) => part.text);
  }

  /**
   * Link or mark each phone number in one message.
   *
   * :param element: A rendered bot message.
   * :param numbers: The Set of numbers the directory holds.
   */
  static link(element, numbers) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement.closest("a, pre, .ns-consent, .phone-unknown")) {
        nodes.push(walker.currentNode);
      }
    }
    for (const node of nodes) {
      const parts = PhoneLinks.parts(node.nodeValue, numbers);
      if (!parts.some((part) => part.number)) {
        continue;
      }
      node.replaceWith(...parts.map((part) => {
        if (!part.number) {
          return part.text;
        }
        const tag = document.createElement(part.known ? "a" : "span");
        tag.textContent = part.text;
        if (part.known) {
          tag.className = "phone-link";
          tag.href = `tel:${part.number}`;
        } else {
          tag.className = "phone-unknown";
          const note = document.createElement("strong");
          note.textContent = " (not in the Legal Aid Finder directory: do not rely on it)";
          tag.append(note);
        }
        return tag;
      }));
    }
  }
}
