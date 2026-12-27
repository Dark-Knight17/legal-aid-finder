// Someone facing abuse may share a phone with the person who hurts them. Once the finder or the chat
// is about abuse, the page shows a button that leaves it at once, and says what the phone still keeps.
import { AnswerCheck } from "./answer-check.js";

/**
 * Shows and runs the "Leave now" button.
 */
export class QuickExit {
  /**
   * An ordinary page that loads fast.
   */
  static ELSEWHERE = "https://www.google.com/";

  /**
   * Names in an answer that show the chat is about abuse, whatever language the visitor wrote in.
   */
  static AGENCIES = /\b(?:NAPTIP|DSVA|Domestic and Sexual Violence)\b/;

  /**
   * Whether the finder, and whether the chat, is about abuse now.
   */
  static about = { finder: false, chat: false };

  /**
   * Wire the button, and watch the chat, which the runtime draws later.
   */
  static start() {
    document.querySelector("#leave").addEventListener("click", QuickExit.leave);
    const app = document.querySelector("#agent-app");
    new MutationObserver(() => {
      if (!QuickExit.about.chat && QuickExit.isAboutAbuse(app)) {
        app.before(QuickExit.warning());
        QuickExit.set("chat", true);
      }
    }).observe(app, { childList: true, subtree: true });
  }

  /**
   * Tell whether the chat is about abuse.
   *
   * :param app: The assistant's container.
   * :return: True when a message shows it.
   */
  static isAboutAbuse(app) {
    return [...app.querySelectorAll(".ns-msg.user")].some((x) => AnswerCheck.VIOLENCE.test(x.textContent))
      || [...app.querySelectorAll(".ns-msg.bot")].some((x) => QuickExit.AGENCIES.test(x.textContent));
  }

  /**
   * Show the button while either part of the page is about abuse.
   *
   * :param part: "finder" or "chat".
   * :param on: Whether that part is.
   */
  static set(part, on) {
    QuickExit.about[part] = on;
    const show = QuickExit.about.finder || QuickExit.about.chat;
    document.querySelector("#leave").hidden = !show;
    document.body.classList.toggle("can-leave", show);
  }

  /**
   * What the phone keeps, which a web page cannot remove.
   *
   * :return: The note.
   */
  static warning() {
    const note = document.createElement("p");
    note.className = "phone-note";
    note.append(
      Object.assign(document.createElement("strong"), { textContent: "Does someone else check this phone?" }),
      " This site stays in the browser history, and calls stay in the call list. Delete them only if that is safe for you. “Leave now”, at the top, closes this page and opens Google.",
    );
    return note;
  }

  /**
   * Clear the screen, then go. The new page takes this one's place in the tab, so Back does not
   * return to it.
   */
  static leave() {
    document.body.hidden = true;
    document.title = "Google";
    location.replace(QuickExit.ELSEWHERE);
  }
}
