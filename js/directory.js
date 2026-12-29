// The directory's data and rules: which offices give free legal help in each state, who
// takes which kind of problem, and who qualifies. It reads no page and changes nothing, so
// the page (js/app.js), the assistant's actions (site-actions.js) and other sites' calls
// (bridge/bridge-actions.js) all use this one module and give the same answers.

/**
 * Which provider to list first for each kind of problem. In Lagos the Public Defender comes
 * first for an arrest: its line is free, it handles bail at the station, and it has no
 * minimum-wage limit. For abuse, the lines that answer day and night come first, because the others
 * keep office hours. The two Lagos bodies appear only for Lagos, and a provider that does not take the problem is left out.
 */
const ORDER = {
  arrest: ["lagos_public_defender", "legal_aid_council", "human_rights_commission", "lagos_police_complaints"],
  criminal_charge: ["lagos_public_defender", "legal_aid_council"],
  rights_violation: ["human_rights_commission", "legal_aid_council", "lagos_public_defender", "lagos_police_complaints"],
  violence: ["lagos_violence_agency", "lagos_mirabel_centre", "naptip", "lagos_public_defender", "lagos_women_lawyers", "human_rights_commission", "legal_aid_council"],
  family: ["lagos_public_defender", "lagos_women_lawyers", "lagos_mediation_bureau", "legal_aid_council", "lagos_justice_ministry"],
  work: ["lagos_public_defender", "lagos_mediation_bureau", "legal_aid_council", "lagos_justice_ministry"],
  housing: ["lagos_public_defender", "lagos_mediation_bureau", "legal_aid_council"],
  accident: ["legal_aid_council", "lagos_public_defender"],
  money: ["lagos_public_defender", "lagos_mediation_bureau", "legal_aid_council", "lagos_justice_ministry"],
  consumer: ["lagos_consumer_agency", "consumer_commission", "legal_aid_council"],
  other: ["legal_aid_council", "lagos_public_defender", "lagos_justice_ministry", "lagos_mediation_bureau", "lagos_women_lawyers"],
};

/**
 * Towns and districts people name that are not local government areas or office towns.
 */
const KNOWN_PLACES = {
  FCT: ["abuja", "federal capital territory", "garki", "wuse", "maitama", "asokoro", "gwarinpa", "gwarimpa", "kubwa", "lugbe", "nyanya", "jabi", "utako"],
  Lagos: ["lekki", "victoria island", "vi", "yaba", "ajah", "ikoyi", "festac", "ogba", "ajegunle", "oshodi", "isolo", "ebute metta", "alausa", "maryland", "gbagada", "somolu", "ibeju lekki"],
  Rivers: ["ph", "phc", "portharcourt"],
  Osun: ["ife", "ile ife", "ilesa", "oshogbo"],
  Oyo: ["ogbomoso", "saki"],
  Ogun: ["ota", "sango ota", "sagamu", "ijebu ode"],
  Kaduna: ["kafanchan"],
  Delta: ["effurun", "ughelli"],
  Edo: ["benin"],
  Plateau: ["bukuru"],
  "Akwa Ibom": ["akwaibom"],
  "Cross River": ["cross rivers"],
  Nasarawa: ["nassarawa"],
};

/**
 * The words that only tell one local government area from its neighbours.
 */
const DIRECTIONS = /\s+(north east|north west|south east|south west|north|south|east|west|central|municipal|mainland|island)$/;

/**
 * The directory of free legal help.
 */
export class Directory {
  /**
   * The loaded directory, shared by every caller on the page.
   */
  static loading = null;

  /**
   * Index the offices and places.
   *
   * :param directory: data/directory.json, parsed.
   * :param providers: data/providers.json, parsed.
   */
  constructor(directory, providers) {
    this.checkedOn = directory.checked_on;
    this.states = directory.states;
    this.calls = providers.calls;
    // A number that did not connect when it was called is not given to anyone.
    const working = (item) => ({ ...item, phones: item.phones.filter((phone) => !this.calls.failed.includes(phone)) });
    this.offices = directory.offices.map(working);
    this.providers = providers.providers.map((p) => ({ ...p, lines: p.lines.map(working).filter((line) => line.phones.length) }));
    this.problems = providers.problems;
    this.emergency = providers.emergency;
    this.eligibility = providers.eligibility;
    this.places = this.indexPlaces();
    this.numbers = this.indexNumbers();
  }

  /**
   * Load the data once.
   *
   * :return: A promise of the directory.
   */
  static load() {
    if (!Directory.loading) {
      const read = async (file) => {
        const response = await fetch(new URL(`../data/${file}`, import.meta.url));
        if (!response.ok) {
          throw new Error(`Could not read ${file} (${response.status})`);
        }
        return response.json();
      };
      Directory.loading = Promise.all([read("directory.json"), read("providers.json")])
        .then(([directory, providers]) => new Directory(directory, providers));
      // A failed load may be tried again.
      Directory.loading.catch(() => {
        Directory.loading = null;
      });
    }
    return Directory.loading;
  }

  /**
   * Write a place name the way the index holds it.
   *
   * :param text: A place name.
   * :return: The name in lower case, without punctuation or "state".
   */
  static normal(text) {
    return String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f’']/g, "")
      .replace(/[^a-z0-9]+/g, " ").replace(/\b(state|lga|local government area|local government|nigeria)\b/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  /**
   * Map every place name to the states that have a place of that name.
   *
   * :return: A Map of name to a Set of state names.
   */
  indexPlaces() {
    const index = new Map();
    const add = (name, state) => {
      const key = Directory.normal(name);
      if (key) {
        index.set(key, (index.get(key) || new Set()).add(state));
      }
    };
    for (const state of this.states) {
      add(state.capital, state.name);
      for (const area of state.areas) {
        // "Yamaltu/Deba" is known by either name, and "Aba North" also as "Aba".
        for (const part of [area, ...area.split("/")]) {
          add(part, state.name);
          add(Directory.normal(part).replace(DIRECTIONS, ""), state.name);
        }
      }
      for (const place of KNOWN_PLACES[state.name] || []) {
        add(place, state.name);
      }
    }
    for (const office of this.offices) {
      add(office.town, office.also_in || office.state);
      if (office.also_in) {
        add(office.town, office.state);
      }
    }
    // A state's own name always means the state, though Kano also has an area called Nasarawa.
    for (const state of this.states) {
      index.set(Directory.normal(state.name), new Set([state.name]));
    }
    return index;
  }

  /**
   * List every phone number the directory holds.
   *
   * :return: A Set of numbers without spaces.
   */
  indexNumbers() {
    const numbers = new Set([this.emergency.number]);
    for (const provider of this.providers) {
      for (const line of provider.lines) {
        line.phones.forEach((phone) => numbers.add(phone));
      }
    }
    for (const office of this.offices) {
      office.phones.forEach((phone) => numbers.add(phone));
    }
    return numbers;
  }

  /**
   * Whether someone answered a number when it was called.
   *
   * :param phone: The number, with or without spaces.
   * :return: True when someone did.
   */
  answered(phone) {
    return phone.replace(/ /g, "") in this.calls.answered;
  }

  /**
   * Find the state a place is in.
   *
   * :param text: A state, town or local government area, such as "Warri" or "Ikeja, Lagos".
   * :return: The state's name, or a list of states when the name is in more than one, or null.
   */
  resolvePlace(text) {
    const words = Directory.normal(text).split(" ").filter(Boolean);
    let best = null;
    // The longest name wins, so "Port Harcourt" is not read as a shorter place. A state's
    // own name wins over a town's, so "Surulere, Oyo" is in Oyo.
    for (let size = words.length; size > 0; size -= 1) {
      for (let at = 0; at + size <= words.length; at += 1) {
        const name = words.slice(at, at + size).join(" ");
        if (this.states.some((s) => Directory.normal(s.name) === name)) {
          return [...this.places.get(name)][0];
        }
        best = best || this.places.get(name) || null;
      }
    }
    if (!best) {
      return null;
    }
    return best.size === 1 ? [...best][0] : [...best];
  }

  /**
   * Write a phone number in groups, so people can read it out.
   *
   * :param phone: A number, such as "08059890539".
   * :return: The number, such as "0805 989 0539".
   */
  static spaced(phone) {
    return phone.length === 11 ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}` : phone;
  }

  /**
   * The address on this page that shows a state's offices for a problem. Abuse is left out, because
   * an address stays in the browser's history.
   *
   * :param state: The state's name.
   * :param problem: A problem id, or "".
   * :return: The address, such as "#lagos/arrest".
   */
  static link(state, problem = "") {
    return `#${state.toLowerCase().replace(/ /g, "-")}${problem && problem !== "violence" ? `/${problem}` : ""}`;
  }

  /**
   * One provider by its id.
   *
   * :param id: The id, such as "legal_aid_council".
   * :return: The provider, or undefined.
   */
  provider(id) {
    return this.providers.find((p) => p.id === id);
  }

  /**
   * Who can help with a problem in a place, best first.
   *
   * :param place: A state, town or local government area.
   * :param problem: A problem id, or "" for any problem.
   * :return: The state, the emergency number, and each provider with why it fits, who can use
   *   it, its national lines and its offices in the state. Or {ok: false, reason}.
   */
  findHelp(place, problem = "") {
    const state = this.resolvePlace(place);
    if (!state) {
      return { ok: false, reason: `The directory does not know "${place}". Ask which of Nigeria's 36 states, or the FCT, the person is in.` };
    }
    if (Array.isArray(state)) {
      return { ok: false, reason: `There is a place called "${place}" in ${state.join(" and in ")}. Ask which one is meant.`, states: state };
    }
    const kind = this.problems.find((p) => p.id === problem);
    const order = ORDER[kind?.id || "other"];
    const ids = kind ? order : [...order, "human_rights_commission"];
    const near = Directory.normal(place);
    const helpers = [];
    for (const id of ids) {
      const provider = this.provider(id);
      const offices = this.officesFor(id, state);
      const elsewhere = provider.covers === "Lagos State only" && state !== "Lagos";
      if (elsewhere || (!offices.length && !provider.no_office_note) || (kind && !provider.helps_with[kind.id])) {
        continue;
      }
      // The office in the town the person named comes first.
      const here = (o) => near !== Directory.normal(state) && ` ${near} `.includes(` ${Directory.normal(o.town)} `);
      const sorted = [...offices.filter(here), ...offices.filter((o) => !here(o))];
      helpers.push({
        provider: provider.name,
        provider_id: id,
        why: kind ? provider.helps_with[kind.id] : provider.what,
        who_can_use_it: provider.who,
        cost: provider.cost,
        national_lines: provider.lines.map((line) => ({ ...line, phones: line.phones.map(Directory.spaced) })),
        apply_online: provider.apply_online,
        offices: sorted.map((o) => {
          const office = Directory.officeResult(o);
          if (office.no_number && provider.line_note) {
            office.no_number = provider.line_note;
          }
          return office;
        }),
        ...Directory.whoAnswered(this, provider, offices),
        ...(provider.line_note ? { line_note: provider.line_note } : {}),
        ...(provider.x ? { x: `@${provider.x.handle}`, x_note: Directory.X_NOTE } : {}),
        ...(provider.x_warning ? { x_warning: provider.x_warning } : {}),
        ...(offices.length ? {} : { no_office_note: provider.no_office_note }),
        ...(provider.checked_on ? { checked_on: provider.checked_on } : {}),
      });
    }
    // A provider whose lines do not connect comes last: whoever is called first must be able to answer.
    helpers.sort((a, b) => Directory.canCall(b) - Directory.canCall(a));
    return {
      ok: true,
      state: state === "FCT" ? "FCT (Abuja)" : state,
      problem: kind?.label || "Any legal problem",
      emergency: this.emergency.text,
      helpers,
      before_you_go: "Call before you travel. Numbers and offices change; if one does not answer, use the provider's national line.",
      checked_on: this.checkedOn,
      page_link: Directory.link(state, kind?.id || ""),
    };
  }

  /**
   * The provider's numbers that someone answered, for a result.
   *
   * :param directory: The directory.
   * :param provider: The provider.
   * :param offices: Its offices in the result.
   * :return: {answered_when_called: [...]}, or {} when none was answered.
   */
  static whoAnswered(directory, provider, offices) {
    const phones = [...provider.lines, ...offices].flatMap((item) => item.phones).filter((phone) => directory.answered(phone));
    return phones.length ? { answered_when_called: [...new Set(phones)].map((phone) => `${Directory.spaced(phone)}, on ${directory.calledOn(phone)}`) } : {};
  }

  /**
   * The day someone answered a number, such as "28 December 2026".
   *
   * :param phone: The number, with or without spaces.
   * :return: The date in words.
   */
  calledOn(phone) {
    return new Date(`${this.calls.answered[phone.replace(/ /g, "")]}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }

  /**
   * What to say wherever an X account is given: a post is public, and stays.
   */
  static X_NOTE = "Posts on X are public. Do not post names or private details there: ask the agency to message you.";

  /**
   * Whether one of a helper's numbers can be called.
   *
   * :param helper: One helper from find_legal_help.
   * :return: True when it has a line or an office number.
   */
  static canCall(helper) {
    return helper.national_lines.length > 0 || helper.offices.some((o) => o.phones.length > 0);
  }

  /**
   * The providers to show before a state is known.
   *
   * :param problem: A problem id, or "" for any problem.
   * :return: The providers that take it, best first. For any problem, all of them.
   */
  nationalLines(problem = "") {
    const all = problem ? ORDER[problem].map((id) => this.provider(id)) : this.providers;
    // For abuse, a line that answers day and night leads, wherever it is. Otherwise a service for one state comes last.
    const last = (p) => (p.lines.length ? 0 : 2) + (p.covers === "Lagos State only" && problem !== "violence" ? 1 : 0);
    return [...all].sort((a, b) => last(a) - last(b));
  }

  /**
   * A provider's name, with "Lagos only" when it serves no other state.
   *
   * :param provider: The provider.
   * :return: The name.
   */
  static nameWithPlace(provider) {
    return provider.covers === "Lagos State only" ? `${provider.name} (Lagos only)` : provider.name;
  }

  /**
   * A provider's offices for a state. When it has none there, its office for the state's zone.
   *
   * :param id: The provider's id.
   * :param state: The state's name.
   * :return: The offices. One from the zone has serves, which says which state it stands in for.
   */
  officesFor(id, state) {
    const all = this.offices.filter((o) => o.provider === id);
    const here = all.filter((o) => o.state === state || o.also_in === state);
    if (here.length) {
      return here;
    }
    const zone = this.states.find((s) => s.name === state)?.zone;
    return all.filter((o) => o.zone && o.zone === zone).map((o) => ({ ...o, serves: state }));
  }

  /**
   * What a result says about one office.
   *
   * :param office: An office from the data.
   * :return: Its name, town, address, phones, email, and a note when it has no number.
   */
  static officeResult(office) {
    const out = { name: office.name, town: office.town, address: office.address, phones: office.phones.map(Directory.spaced) };
    if (office.email) {
      out.email = office.email;
    }
    if (office.serves) {
      out.note = `There is no office in ${office.serves}. This one, in ${office.state}, covers the ${office.zone} zone.`;
    }
    if (!office.phones.length) {
      out.no_number = "There is no working number here for this office. Use the provider's own line or national line.";
    }
    out.source = office.source;
    return out;
  }

  /**
   * Everything the directory holds about one provider, apart from its offices.
   *
   * :param id: The provider's id.
   * :return: The provider, or {ok: false, reason}.
   */
  getProvider(id) {
    const provider = this.provider(id);
    if (!provider) {
      return { ok: false, reason: `No provider "${id}". Use one of: ${this.providers.map((p) => p.id).join(", ")}.` };
    }
    const { helps_with: helps, short, lines, no_office_note: _, x, ...rest } = provider;
    return {
      ok: true,
      ...rest,
      lines: lines.map((line) => ({ ...line, phones: line.phones.map(Directory.spaced) })),
      ...(x ? { x: `@${x.handle}`, x_note: Directory.X_NOTE } : {}),
      helps_with: this.problems.filter((p) => helps[p.id]).map((p) => ({ problem: p.label, how: helps[p.id] })),
      offices: `${this.offices.filter((o) => o.provider === id).length} offices. Use find_legal_help with a state for their addresses and numbers.`,
      checked_on: provider.checked_on || this.checkedOn,
    };
  }

  /**
   * Who qualifies for the Legal Aid Council's help, and how an income compares with the limit.
   * It never decides a case: only the Council can.
   *
   * :param income: A person's monthly income in naira, or null when not given.
   * :return: The rules, what the income means under them, and who helps without an income limit.
   */
  whoQualifies(income = null) {
    const wage = this.eligibility.minimum_wage;
    const naira = (n) => `₦${n.toLocaleString("en-NG")}`;
    let reading = null;
    if (income !== null) {
      if (income <= wage) {
        reading = `${naira(income)} a month is not above the minimum wage of ${naira(wage)}, so it is within the usual income limit. The Council also looks at property.`;
      } else if (income <= wage * 10) {
        reading = `${naira(income)} a month is above the minimum wage of ${naira(wage)}, so the Council would help only in exceptional circumstances. Ask the office anyway: the Council decides.`;
      } else {
        reading = `${naira(income)} a month is more than ten times the minimum wage of ${naira(wage)}. The Council's Board may help only if the person contributes to the cost.`;
      }
    }
    return {
      ok: true,
      applies_to: "The Legal Aid Council",
      income_reading: reading,
      minimum_wage: this.eligibility.minimum_wage_note,
      rules: this.eligibility.rules,
      crimes_covered: this.eligibility.crimes,
      civil_claims_listed: this.eligibility.civil_claims,
      list_source: this.eligibility.list_source,
      without_an_income_limit: "The National Human Rights Commission takes complaints from anyone whose rights were violated. In Lagos, the Bureau of the Public Defender helps residents who cannot afford a lawyer. The Consumer Protection Commission takes complaints about goods and services from anyone. For abuse, NAPTIP and, in Lagos, the Domestic and Sexual Violence Agency take calls from anyone.",
      who_decides: "Only the provider decides who qualifies.",
    };
  }

  /**
   * What the directory is, holds and does not hold.
   *
   * :return: The facts.
   */
  info() {
    return {
      ok: true,
      is: "An independent directory of free legal help in Nigeria. It is not run by the government or by any provider it lists.",
      holds: this.providers.map((p) => `${p.name}: ${this.offices.filter((o) => o.provider === p.id).length} offices. ${p.covers}.`),
      checked_on: this.checkedOn,
      how_checked: "Every address and number was compared with the provider's own official page on that date, or on the date shown with the provider. We have begun calling the numbers, and have not called every one.",
      does_not_hold: ["Private lawyers and their fees", "Charities and non-governmental groups, until their details can be checked", "Court or police station addresses", "Legal advice about a person's own case"],
      emergency: this.emergency.text,
      national_lines: this.providers.map((p) => `${p.name}: ${p.lines[0]?.phones.map(Directory.spaced).join(" or ") || p.line_note}`),
      for_offices: "This result has no office addresses. To name an office, call find_legal_help with the state first.",
      about_the_law: "For what the Constitution says about a right, see Civic Library: https://civic-library.pages.dev/",
    };
  }
}
