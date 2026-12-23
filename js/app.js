// The directory's page: choose a state and a problem, and see who to call. It uses the same
// Directory methods as the assistant (site-actions.js), so both give the same answers.
import { Directory } from "./directory.js";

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
   * Find the page's elements.
   *
   * :param directory: The loaded Directory.
   */
  constructor(directory) {
    this.directory = directory;
    this.state = document.querySelector("#state");
    this.problem = document.querySelector("#problem");
    this.results = document.querySelector("#results");
  }

  /**
   * Load the data, draw the page and follow the address's #state/problem.
   *
   * :return: A promise of the page object, or null when the data did not load.
   */
  static async start() {
    try {
      const page = new App(await Directory.load());
      page.draw();
      return page;
    } catch (error) {
      document.querySelector("#load-error").hidden = false;
      console.error("The directory could not load", error);
      return null;
    }
  }

  /**
   * Fill the lists, the rules and the footer, and wire up the form and links.
   */
  draw() {
    for (const { name } of [...this.directory.states].sort((a, b) => a.name.localeCompare(b.name))) {
      this.state.append(make("option", { value: name, textContent: name === "FCT" ? "FCT (Abuja)" : name }));
    }
    for (const { id, label } of this.directory.problems) {
      this.problem.append(make("option", { value: id, textContent: label }));
    }
    this.drawRules();
    document.querySelector("#checked").textContent = `Every address and number here was compared with the provider's own official page on ${App.date(this.directory.checkedOn)}. We have not called every number, so call before you travel.`;
    document.querySelector("#find-form").addEventListener("submit", (event) => event.preventDefault());
    const choose = () => {
      if (this.state.value) {
        history.replaceState(null, "", Directory.link(this.state.value, this.problem.value));
      } else {
        history.replaceState(null, "", location.pathname + location.search);
      }
      this.show();
    };
    this.state.addEventListener("change", choose);
    this.problem.addEventListener("change", choose);
    window.addEventListener("hashchange", this.followHash.bind(this));
    this.followHash();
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
      this.problem.value = this.directory.problems.some((p) => p.id === problem) ? problem : "";
      this.show();
      document.querySelector("#finder").scrollIntoView();
    } else if (!this.results.childElementCount) {
      this.show();
    }
  }

  /**
   * Draw who helps in the chosen state, or the national lines before a state is chosen.
   */
  show() {
    if (!this.state.value) {
      const cards = this.directory.providers.map((p) => App.card(p.name, p.what, p, [
        make("div", { className: "lines" }, ...p.lines.map((line) => App.line(line))),
      ]));
      this.results.replaceChildren(make("h3", { textContent: "Lines you can call from anywhere" }), make("div", { className: "cards" }, ...cards));
      return;
    }
    const found = this.directory.findHelp(this.state.value, this.problem.value);
    const cards = found.helpers.map((helper) => {
      const provider = this.directory.provider(helper.provider_id);
      const lines = make("div", { className: "lines" }, ...provider.lines.map((line) => App.line(line)));
      // The local office comes first, unless the only numbers are the provider's main lines.
      return App.card(helper.provider, helper.why, provider, helper.offices.some((o) => o.phones.length)
        ? [App.offices(helper, provider), make("div", { className: "backup" }, make("h5", { textContent: "National lines, if the office does not answer" }), lines)]
        : [lines, App.offices(helper, provider)]);
    });
    const danger = this.problem.value === "violence" ? make("p", { className: "danger-note", textContent: found.emergency }) : null;
    this.results.replaceChildren(...[
      make("h3", { textContent: `Free legal help in ${found.state}` }),
      danger,
      make("p", { className: "advice", textContent: `${found.before_you_go} Checked ${App.date(found.checked_on)}.` }),
      make("div", { className: "cards" }, ...cards),
    ].filter(Boolean));
  }

  /**
   * One provider's card.
   *
   * :param name: The provider's name.
   * :param why: Why it fits, or what it does.
   * :param provider: The provider.
   * :param parts: Its lines and offices.
   * :return: The card.
   */
  static card(name, why, provider, parts) {
    return make("article", { className: "card" },
      make("h4", { textContent: name }),
      make("p", { className: "why", textContent: why }),
      ...parts,
      make("p", { className: "terms" }, make("strong", { textContent: "Who can use it: " }), `${provider.who} ${provider.cost}`),
      make("p", { className: "terms links" },
        provider.apply_online && make("a", { href: provider.apply_online, target: "_blank", rel: "noopener noreferrer", textContent: provider.id === "legal_aid_council" ? "Apply online ↗" : "Complain online ↗" }),
        make("a", { href: `mailto:${provider.email}`, textContent: provider.email }),
        ...provider.sources.slice(0, 1).map((s) => make("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", textContent: "Official page ↗" }))),
    );
  }

  /**
   * One national line: its label, hours and numbers to tap.
   *
   * :param line: A line from the data.
   * :return: The element.
   */
  static line(line) {
    return make("div", { className: "line" },
      make("span", { className: "line-label", textContent: line.hours ? `${line.label}, ${line.hours}` : line.label }),
      make("span", { className: "numbers" }, ...line.phones.map((phone) => App.call(phone))));
  }

  /**
   * A link that calls a number.
   *
   * :param phone: The number, without spaces.
   * :param label: What the number reaches, for screen readers.
   * :return: The link.
   */
  static call(phone, label = "") {
    const a = make("a", { className: "call", href: `tel:${phone}`, textContent: Directory.spaced(phone) });
    a.setAttribute("aria-label", `Call ${Directory.spaced(phone)}${label ? `, ${label}` : ""}`);
    return a;
  }

  /**
   * A provider's offices in the state.
   *
   * :param helper: One helper from findHelp().
   * :param provider: The provider.
   * :return: The list.
   */
  static offices(helper, provider) {
    const list = make("ul", { className: "offices" }, ...helper.offices.map((office) => {
      const label = `${provider.short}, ${office.town}`;
      const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${provider.name}, ${office.address}, Nigeria`)}`;
      return make("li", {},
        make("p", { className: "office-name", textContent: office.name === "State office" ? `${office.town} (state office)` : office.name }),
        make("p", { className: "address" }, `${office.address}. `, make("a", { className: "map", href: map, target: "_blank", rel: "noopener noreferrer", textContent: "Map ↗" })),
        office.phones.length
          ? make("p", { className: "numbers" }, ...office.phones.map((phone) => App.call(phone.replace(/ /g, ""), label)))
          : make("p", { className: "no-number", textContent: "No number published. Use the main lines." }));
    }));
    return make("div", {}, make("h5", { textContent: helper.offices.length === 1 ? "Office" : `${helper.offices.length} offices` }), list);
  }

  /**
   * Draw who qualifies, from the same rules the assistant reads.
   */
  drawRules() {
    const rules = this.directory.whoQualifies();
    const source = this.directory.eligibility;
    const row = (title, ...body) => make("div", { className: "rule" }, make("h3", { textContent: title }), ...body);
    const items = (list) => make("ul", {}, ...list.map((text) => make("li", { textContent: text })));
    document.querySelector("#who-qualifies").append(
      row("No income limit", make("p", { textContent: rules.without_an_income_limit })),
      row("Legal Aid Council: up to the minimum wage", make("p", { textContent: rules.minimum_wage }),
        items(rules.rules.slice(1, 5).map((r) => r.text))),
      row("If you are arrested", make("p", { textContent: rules.rules[5].text }), make("p", { className: "cite", textContent: rules.rules[5].cite })),
      row("What the Council takes",
        make("p", {}, make("strong", { textContent: "Crimes: " }), `${rules.crimes_covered.join(", ")}.`),
        make("p", {}, make("strong", { textContent: "Claims: " }), `${rules.civil_claims_listed.join("; ")}.`),
        make("p", { textContent: "It also has a civil service for other cases. If yours is not here, ask." }),
        make("p", { className: "cite" }, `${rules.list_source}. `, make("a", { href: source.act_source, target: "_blank", rel: "noopener noreferrer", textContent: "Read the Act ↗" }))),
    );
  }
}

if (typeof document !== "undefined") {
  await App.start();
}
