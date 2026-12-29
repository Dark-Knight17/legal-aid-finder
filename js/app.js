// The directory's page: choose a state and a problem, and see who to call first. It uses the
// same Directory methods as the assistant (site-actions.js), so both give the same answers.
import { Directory } from "./directory.js";
import { QuickExit } from "./quick-exit.js";

/**
 * Make an element.
 *
 * :param tag: The tag name.
 * :param props: Properties to set, such as className or textContent.
 * :param children: Elements or strings to put in it. Empty ones are skipped.
 * :return: The element.
 */
function make(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter(Boolean));
  return element;
}

/**
 * Runs the directory page.
 */
export class App {
  /**
   * The width from which the results sit beside the questions, as in styles.css.
   */
  static WIDE = "(min-width: 56.25em)";

  /**
   * Find the page's elements.
   *
   * :param directory: The loaded Directory.
   */
  constructor(directory) {
    this.directory = directory;
    this.state = document.querySelector("#state");
    this.results = document.querySelector("#results");
    this.missing = document.querySelector("#missing");
    this.clear = document.querySelector("#clear");
    this.said = document.querySelector("#results-said");
    this.title = document.title;
  }

  /**
   * Load the data, draw the page and follow the address's #state/problem.
   *
   * :return: A promise of the page object, or null when the data did not load.
   */
  static async start() {
    try {
      const page = new App(await Directory.load());
      for (const part of document.querySelectorAll("#state, .show-results")) {
        part.disabled = false;
      }
      page.draw();
      return page;
    } catch (error) {
      document.querySelector("#results .loading")?.remove();
      // Without the data the questions have no answers, so only the message and its number stay.
      for (const part of document.querySelectorAll("#find-form .question, #find-form button, #who")) {
        part.hidden = true;
      }
      document.querySelector("#load-error").hidden = false;
      console.error("The directory could not load", error);
      return null;
    }
  }

  /**
   * The chosen problem's id, or "".
   */
  get problem() {
    return document.querySelector("#problems input:checked")?.value || "";
  }

  /**
   * Fill the questions, the qualifying check and the footer, and wire up the form and links.
   */
  draw() {
    for (const { name } of [...this.directory.states].sort((a, b) => a.name.localeCompare(b.name))) {
      this.state.append(make("option", { value: name, textContent: App.place(name) }));
    }
    document.querySelector("#problems").append(...this.directory.problems.map(({ id, label }) => make("label", {},
      make("input", { type: "radio", name: "problem", value: id }), make("span", { textContent: label }))));
    this.drawCheck();
    const form = document.querySelector("#find-form");
    form.addEventListener("change", () => {
      this.remember();
      this.show(true);
    });
    this.clear.addEventListener("click", () => {
      form.reset();
      this.remember();
      this.show(true);
      this.state.focus();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.state.value) {
        this.missing.hidden = false;
        this.state.setAttribute("aria-invalid", "true");
        this.state.focus();
        return;
      }
      this.goToResults();
    });
    window.addEventListener("hashchange", this.followHash.bind(this));
    this.followHash();
  }

  /**
   * Put the choices in the address, so the page can be shared, saved and reloaded. Never for abuse:
   * the address can stay in the browser's history, where someone else may see it.
   */
  remember() {
    history.replaceState(null, "", this.state.value && this.problem !== "violence"
      ? Directory.link(this.state.value, this.problem)
      : location.pathname + location.search);
  }

  /**
   * Move to the results. On a wide screen they are already in view.
   */
  goToResults() {
    if (!window.matchMedia(App.WIDE).matches) {
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.results.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    }
    this.results.focus({ preventScroll: true });
  }

  /**
   * Write a date in words.
   *
   * :param iso: A date, such as "2026-12-23".
   * :return: The date, such as "23 December 2026".
   */
  static date(iso) {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  /**
   * Show what the address asks for, such as #lagos/arrest.
   */
  followHash() {
    const [place, problem = ""] = decodeURIComponent(location.hash.slice(1)).split("/");
    const state = this.directory.states.find((s) => Directory.link(s.name) === `#${place}`);
    if (state) {
      this.state.value = state.name;
      for (const input of document.querySelectorAll("#problems input")) {
        input.checked = input.value === problem;
      }
      if (this.problem === "violence") {
        // An old link can still name it. Take it out of the address.
        this.remember();
      }
      this.show();
      this.goToResults();
    } else if (!this.results.querySelector("h2")) {
      this.show();
    }
  }

  /**
   * Draw who to call in the chosen state, or the national lines before one is chosen.
   *
   * :param changed: True after the visitor changed an answer, to point out the new result.
   */
  show(changed = false) {
    this.missing.hidden = true;
    this.state.removeAttribute("aria-invalid");
    this.clear.hidden = !this.state.value && !this.problem;
    this.results.classList.toggle("changed", changed);
    const heading = this.state.value ? `Who to call in ${App.place(this.state.value)}` : "Call now, from any state";
    document.title = this.state.value && this.problem !== "violence" ? `${heading} | Legal Aid Finder` : this.title;
    QuickExit.set("finder", this.problem === "violence");
    if (changed) {
      this.said.textContent = heading;
    }
    if (!this.state.value) {
      const lines = this.directory.nationalLines(this.problem).map((p) => make("div", { className: "helper" },
        make("h3", { textContent: Directory.nameWithPlace(p) }),
        make("p", { textContent: this.problem ? p.helps_with[this.problem] : p.what }),
        ...(p.lines.length ? [App.call(p.lines[0].phones[0], p.short), App.hours(p.lines[0])] : [make("p", { className: "note", textContent: p.line_note })]),
        App.onX(p)));
      this.results.replaceChildren(
        make("h2", { textContent: heading }),
        make("p", { className: "sub", textContent: "Or choose your state to see the office nearest you." }),
        ...this.abuseNotes(),
        ...lines);
      return;
    }
    const found = this.directory.findHelp(this.state.value, this.problem);
    const what = this.directory.problems.find((p) => p.id === this.problem);
    const [first, ...others] = found.helpers;
    this.results.replaceChildren(...[
      make("h2", { textContent: heading }),
      make("p", { className: "sub", textContent: what ? `For: ${what.label.toLowerCase()}` : "For any legal problem. Say what happened for a closer match." }),
      ...this.abuseNotes(),
      this.helper(first, true),
      others.length ? make("h3", { className: "then", textContent: "They can help too" }) : null,
      ...others.map((helper) => this.helper(helper, false)),
      this.shareButton(found),
    ].filter(Boolean));
  }

  /**
   * For abuse, say again to call 112 when in danger, and warn about a phone that others check.
   *
   * :return: The notes, or none for any other problem.
   */
  abuseNotes() {
    return this.problem === "violence"
      ? [make("p", { className: "danger-note" }, "In danger now? ", make("a", { href: "tel:112", textContent: "Call 112" }), " first. It is free."), QuickExit.warning()]
      : [];
  }

  /**
   * The email link that reports a wrong number. A sent email stays on the phone, so for abuse it
   * names nobody.
   *
   * :param email: Who reads the reports.
   * :param provider: The provider's short name.
   * :param state: The chosen state.
   * :param problem: The chosen problem's id, or "".
   * :return: The mailto address.
   */
  static reportAddress(email, provider, state, problem) {
    const quiet = problem === "violence";
    const subject = quiet ? "Legal Aid Finder: a mistake" : `Legal Aid Finder: ${provider}, ${state}`;
    const body = quiet ? "What is wrong?\n\n" : "Which number or address is wrong, and what happened when you tried it?\n\n";
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /**
   * Where to write on X when nobody answers, for an account that the provider's own website links to.
   *
   * :param provider: The provider.
   * :return: The line, or "" when it has no such account.
   */
  static onX(provider) {
    return provider.x
      ? make("p", { className: "spare" }, "Nobody answers? Write to it on X: ", make("a", { href: provider.x.url, target: "_blank", rel: "noopener noreferrer", textContent: `@${provider.x.handle}` }), `. ${Directory.X_NOTE}`)
      : "";
  }

  /**
   * One provider: who it is, the number to call first, and the rest folded away.
   *
   * :param helper: One helper from findHelp().
   * :param first: True for the one to call first.
   * :return: The element.
   */
  helper(helper, first) {
    const provider = this.directory.provider(helper.provider_id);
    const office = helper.offices.find((o) => o.phones.length);
    const national = provider.lines.flatMap((line) => line.phones);
    const [number, ...more] = [...new Set([...(office?.phones || []).map((p) => p.replace(/ /g, "")), ...national])];
    const shown = office || helper.offices[0];
    const place = shown?.name === "State office" ? `${shown.town} office` : shown?.name;
    const lineOf = (phone) => provider.lines.find((line) => line.phones.includes(phone)) || {};
    // The next number to try: one that someone answered when it was called, or else a national line.
    const everywhere = [...more, ...helper.offices.flatMap((o) => o.phones.map((p) => p.replace(/ /g, "")))];
    const spare = everywhere.find((p) => p !== number && this.directory.answered(p)) || more.find((p) => national.includes(p));
    const spareOffice = national.includes(spare) ? null : helper.offices.find((o) => o.phones.some((p) => p.replace(/ /g, "") === spare));
    return make("article", { className: first ? "helper first" : "helper" },
      first ? make("p", { className: "call-first", textContent: "Call first" }) : null,
      make(first ? "h3" : "h4", { textContent: provider.name }),
      make("p", { textContent: helper.why }),
      number ? App.call(number, place ? `${provider.short}, ${place}` : provider.short) : make("p", { className: "note", textContent: provider.line_note }),
      App.hours(lineOf(number)),
      number && this.directory.answered(number) ? make("p", { className: "spare", textContent: `Someone answered this number when we called it on ${this.directory.calledOn(number)}.` }) : null,
      spare ? make("p", { className: "spare" }, "No answer? Try ", App.phoneLink(spare), App.isFree(spare) ? ", free to call" : "", spareOffice ? `, the ${spareOffice.name === "State office" ? `${spareOffice.town} office` : spareOffice.name}` : "", lineOf(spare).hours ? ` (${lineOf(spare).hours})` : "", this.directory.answered(spare) ? ". Someone answered it when we called." : "") : null,
      App.onX(provider),
      shown?.note || helper.no_office_note ? make("p", { className: "note", textContent: shown?.note || helper.no_office_note }) : null,
      shown && make("p", { className: "address" }, make("strong", { textContent: `${place}: ` }), `${shown.address}. `, App.map(provider, shown)),
      make("p", { className: "terms" }, make("strong", { textContent: "Who can use it: " }), provider.who),
      this.everything(helper, provider));
  }

  /**
   * Every office, line and link of one provider, folded away until asked for.
   *
   * :param helper: One helper from findHelp().
   * :param provider: The provider.
   * :return: The details element.
   */
  everything(helper, provider) {
    const count = helper.offices.length;
    const email = helper.offices[0]?.email || provider.email;
    const list = make("ul", { className: "offices" }, ...helper.offices.map((office) => make("li", {},
      make("strong", { textContent: office.name === "State office" ? `${office.town} (state office)` : office.name }),
      make("p", {}, `${office.address}. `, App.map(provider, office)),
      office.phones.length
        ? make("p", {}, ...App.joined(office.phones.map((p) => App.phoneLink(p.replace(/ /g, "")))))
        : make("p", { className: "muted", textContent: provider.lines.length ? `No working number listed here. ${provider.covers === "Lagos State only" ? "Call the number at the top." : "Use the national line."}` : "No working number listed here." }))));
    const lines = provider.lines.map((line) => make("p", {}, make("strong", { textContent: `${line.label}: ` }), ...App.joined(line.phones.map((p) => App.phoneLink(p))), line.hours ? ` (${line.hours})` : ""));
    const link = (href, text) => make("a", { href, target: "_blank", rel: "noopener noreferrer", textContent: text });
    return make("details", {},
      make("summary", { textContent: `${count > 1 ? `${count} offices, all` : "All"} numbers${email ? " and email" : ""}` }),
      ...lines,
      provider.x_warning ? make("p", { textContent: provider.x_warning }) : null,
      email ? make("p", {}, make("strong", { textContent: "Email: " }), make("a", { href: `mailto:${email}`, textContent: email })) : null,
      provider.apply_online ? make("p", {}, link(provider.apply_online, provider.id === "legal_aid_council" ? "Apply online" : "Complain online")) : null,
      count > 1 ? list : null,
      make("p", { className: "muted" }, "Source: ", link(helper.offices[0]?.source || provider.sources[0].url, "the official page"), `, checked ${App.date(provider.checked_on || this.directory.checkedOn)}. `,
        make("a", { href: App.reportAddress(document.querySelector("#contact-email").textContent, provider.short, this.state.value, this.problem), textContent: "Report a wrong number" })));
  }

  /**
   * A state's name as people say it.
   *
   * :param state: The state's name in the data.
   * :return: The name.
   */
  static place(state) {
    return /^FCT/.test(state) ? "Abuja (FCT)" : state;
  }

  /**
   * Tell whether a number costs nothing to call.
   *
   * :param phone: The number, without spaces.
   * :return: True for short codes and 0800 numbers.
   */
  static isFree(phone) {
    return phone.length < 6 || phone.startsWith("0800");
  }

  /**
   * The big button that calls a number.
   *
   * :param phone: The number, without spaces.
   * :param who: Who answers it, for screen readers.
   * :return: The link.
   */
  static call(phone, who) {
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M6.6 3h3l1.5 4.6-2.1 1.7a13 13 0 0 0 5.7 5.7l1.7-2.1 4.6 1.5v3a2 2 0 0 1-2.200 2A17.5 17.5 0 0 1 4.6 5.2 2 2 0 0 1 6.6 3z");
    icon.append(path);
    const a = make("a", { className: "call", href: `tel:${phone}` }, icon, make("span", { textContent: `Call ${Directory.spaced(phone)}` }), App.isFree(phone) ? make("small", { textContent: "Free" }) : null);
    a.setAttribute("aria-label", `Call ${who} on ${Directory.spaced(phone)}${App.isFree(phone) ? ", free" : ""}`);
    return a;
  }

  /**
   * A number as a plain link that calls it.
   *
   * :param phone: The number, without spaces.
   * :return: The link.
   */
  static phoneLink(phone) {
    return make("a", { className: "phone", href: `tel:${phone}`, textContent: Directory.spaced(phone) });
  }

  /**
   * Put "or" between things.
   *
   * :param items: The elements.
   * :return: The elements with the words between them.
   */
  static joined(items) {
    return items.flatMap((item, i) => (i ? [" or ", item] : [item]));
  }

  /**
   * When a line is open, if the provider says.
   *
   * :param line: A line from the data.
   * :return: The paragraph, or null.
   */
  static hours(line) {
    return line.hours ? make("p", { className: "muted", textContent: line.hours }) : null;
  }

  /**
   * A link to an office on a map.
   *
   * :param provider: The provider.
   * :param office: The office.
   * :return: The link.
   */
  static map(provider, office) {
    const a = make("a", {
      className: "map",
      href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${provider.name}, ${office.address}, Nigeria`)}`,
      target: "_blank",
      rel: "noopener noreferrer",
      textContent: "Map",
    });
    a.setAttribute("aria-label", `Map of ${office.address}`);
    return a;
  }

  /**
   * A button that sends the names and numbers to someone else, because the person who needs help
   * is often not the one looking for it.
   *
   * :param found: The result of findHelp().
   * :return: The button and its message.
   */
  shareButton(found) {
    const text = [`Free legal help in ${App.place(found.state)}`, ...found.helpers.filter(Directory.canCall).map((h) => {
      const office = h.offices.find((o) => o.phones.length);
      return `${h.provider}: ${[...new Set([...(office?.phones || []), h.national_lines[0]?.phones[0]].filter(Boolean).map((p) => Directory.spaced(p.replace(/ /g, ""))))].slice(0, 2).join(" or ")}`;
    }), location.href].join("\n");
    const said = make("span", { className: "said" });
    said.setAttribute("role", "status");
    const button = make("button", { type: "button", className: "quiet", textContent: "Send these numbers to someone" });
    button.addEventListener("click", async () => {
      try {
        if (navigator.share) {
          await navigator.share({ text });
        } else {
          await navigator.clipboard.writeText(text);
          said.textContent = "Copied. Paste it into a message.";
        }
      } catch (error) {
        // Closing the share sheet is not a failure.
        if (error.name !== "AbortError") {
          said.textContent = "Your browser did not allow that. Copy this page's address instead.";
        }
      }
    });
    return make("p", { className: "share" }, button, said);
  }

  /**
   * Draw the qualifying check: one question, an answer at once, and the law it comes from.
   */
  drawCheck() {
    const rules = this.directory.whoQualifies();
    const { minimum_wage: wage, act_source: act } = this.directory.eligibility;
    const limit = `₦${wage.toLocaleString("en-NG")}`;
    const answers = {
      yes: `You are within the usual income limit for the Legal Aid Council. It also looks at what you own and whether you have reasonable grounds for your case.`,
      no: `The Legal Aid Council helps people above ${limit} only in exceptional cases. Ask anyway, because the Council decides. ${rules.without_an_income_limit}`,
      unsure: `Call and ask. Checking is free, and only the Council can decide. ${rules.without_an_income_limit}`,
    };
    const answer = make("p", { className: "check-answer" });
    answer.setAttribute("role", "status");
    const option = (value, label) => {
      const input = make("input", { type: "radio", name: "income", value });
      input.addEventListener("change", () => {
        answer.textContent = answers[value];
      });
      return make("label", {}, input, make("span", { textContent: label }));
    };
    const items = (list) => make("ul", {}, ...list.map((text) => make("li", { textContent: text })));
    document.querySelector("#who-qualifies").append(
      make("fieldset", {},
        make("legend", { textContent: `Do you earn ${limit} a month or less?` }),
        make("div", { className: "choices row" }, option("yes", "Yes"), option("no", "No, more"), option("unsure", "Not sure"))),
      answer,
      make("details", {},
        make("summary", { textContent: "What the law says" }),
        make("p", { textContent: rules.minimum_wage }),
        items(rules.rules.map((r) => `${r.text} (${r.cite})`)),
        make("p", {}, make("strong", { textContent: "Crimes the Council defends: " }), `${rules.crimes_covered.join(", ")}.`),
        make("p", {}, make("strong", { textContent: "Claims it takes: " }), `${rules.civil_claims_listed.join("; ")}. It also has a civil service for other cases, so ask if yours is not here.`),
        make("p", {}, make("a", { href: act, target: "_blank", rel: "noopener noreferrer", textContent: "Read the Legal Aid Act 2011" }))));
  }
}

if (typeof document !== "undefined") {
  QuickExit.start();
  await App.start();
}
