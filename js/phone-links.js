// Checks the phone numbers in the assistant's answers against the directory. Civic Library has
// a copy of this file, for the answers this site gives it.

/**
 * Links the phone numbers the assistant writes, and removes any that the directory does not hold.
 * A model can make up a number that looks right, and a wrong one can cost someone in trouble the
 * one call they have.
 */
export class PhoneLinks {
  /**
   * Anything that looks like a Nigerian number, with or without spaces, even with a digit too
   * many or too few; or one of the short codes. "Section 112" is not a phone number.
   */
  static PATTERN = /(?<![\d₦,.]|[Ss]ections? )(?:(?:\+?234[\s-]?\(?0?\)?|\(?0)\d\)?(?:[\s-]?\d){7,12}|\b6472\b|\b627\b|\b112\b)(?!\d|,\d)/g;

  /**
   * What stands in for a number the directory does not hold.
   */
  static REMOVED = "[number removed: it is not in Legal Aid Finder's directory]";

  /**
   * Write a number the way the directory holds it.
   *
   * :param text: A number as written, such as "+234 805 989 0539".
   * :return: The number, such as "08059890539".
   */
  static normal(text) {
    const digits = text.replace(/\D/g, "");
    return digits.startsWith("234") ? `0${digits.slice(3).replace(/^0/, "")}` : digits;
  }

  /**
   * Check the numbers in bot messages now and whenever the chat changes. The runtime shows an
   * answer all at once, and this runs before the browser draws it, so a number that is not in
   * the directory is never seen.
   *
   * :param root: The assistant's container.
   * :param numbers: The Set of numbers the directory holds.
   * :param pending: Gives a promise while the Set is still being read, or null.
   */
  static watch(root, numbers, pending = () => null) {
    const run = () => {
      const wait = pending();
      if (wait) {
        wait.then(run);
        return;
      }
      for (const message of root.querySelectorAll(".ns-msg.bot, .ns-presentation")) {
        PhoneLinks.link(message, numbers);
      }
    };
    new MutationObserver(run).observe(root, { childList: true, subtree: true, characterData: true });
    run();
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
      if (number.length < 5 && !numbers.has(number)) {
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
   * Tell whether a text holds a number that the directory does not.
   *
   * :param text: The text.
   * :param numbers: The Set of numbers the directory holds.
   * :return: True when it does.
   */
  static hasUnknown(text, numbers) {
    return PhoneLinks.parts(text, numbers).some((part) => part.number && !part.known);
  }

  /**
   * Link or remove each phone number in one message.
   *
   * :param element: A rendered bot message.
   * :param numbers: The Set of numbers the directory holds.
   */
  static link(element, numbers) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement.closest("a.phone-link, .ns-consent, .phone-unknown")) {
        nodes.push(walker.currentNode);
      }
    }
    for (const node of nodes) {
      const parts = PhoneLinks.parts(node.nodeValue, numbers);
      if (!parts.some((part) => part.number)) {
        continue;
      }
      // Inside another link, such as a tel: link the model wrote, replace the whole link.
      const target = node.parentElement.closest("a") || node;
      target.replaceWith(...parts.map((part) => {
        if (!part.number) {
          return part.text;
        }
        const tag = document.createElement(part.known ? "a" : "span");
        tag.textContent = part.known ? part.text : PhoneLinks.REMOVED;
        tag.className = part.known ? "phone-link" : "phone-unknown";
        if (part.known) {
          tag.href = `tel:${part.number}`;
        }
        return tag;
      }));
    }
  }
}
