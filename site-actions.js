// Registers the directory's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action here only reads. Each wraps a method of the shared Directory in
// js/directory.js, which the page uses too, so the assistant and the page agree.
import { Directory } from "./js/directory.js";

/**
 * The kinds of problem an agent can pass, as in data/providers.json.
 */
const PROBLEMS = ["arrest", "criminal_charge", "rights_violation", "violence", "family", "work", "housing", "accident", "money", "consumer", "other"];
const PROVIDERS = ["legal_aid_council", "human_rights_commission", "lagos_public_defender", "consumer_commission", "lagos_violence_agency", "naptip",
  "lagos_justice_ministry", "lagos_police_complaints", "lagos_consumer_agency", "lagos_mirabel_centre", "lagos_mediation_bureau", "lagos_women_lawyers"];

/**
 * Describes the directory's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of SiteActions.all()) {
      actions.register(definition);
    }
  }

  /**
   * Every action, for this page and for the bridge.
   *
   * :return: The action definitions.
   */
  static all() {
    return [SiteActions.helpAction(), SiteActions.providerAction(), SiteActions.qualifyAction(), SiteActions.infoAction()];
  }

  /**
   * Describe finding help in a place.
   *
   * :return: The action definition.
   */
  static helpAction() {
    return {
      name: "find_legal_help",
      description: "Find who gives free legal help in a Nigerian state for a kind of problem. Returns the providers, best first, each with why it fits, who can use it, its free or national lines, and its offices with addresses and phone numbers. Offices in the town you name come first. A line with hours is open only then: for violence, name one open day and night first. An office with a note is in another state and covers the visitor's zone: say which state it is in. Call it for every question about where or who to call. If it returns ok false because the place is unknown or in two states, ask the visitor for the state. Copy phone numbers exactly as written.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["place"],
        properties: {
          place: { type: "string", minLength: 2, maxLength: 80, description: "The state, with the town if known, such as 'Lagos', 'Warri, Delta' or 'Abuja'." },
          problem: { type: "string", enum: PROBLEMS, description: "The kind of problem. arrest: arrested or held. criminal_charge: charged with a crime. rights_violation: abuse by police, an official or others. violence: beaten or threatened by a husband, wife, partner or relative, rape, or child abuse, even when it is also a family matter. family: marriage, divorce, children. work: wages, dismissal, injury. housing: rent, eviction. accident. money: debt. consumer: a fake or faulty product, bad service, a refused refund, or an unfair charge by a shop, bank or company. other: anything else or not said." },
        },
      },
      execute: async (args) => (await Directory.load()).findHelp(args.place, args.problem || ""),
    };
  }

  /**
   * Describe reading one provider.
   *
   * :return: The action definition.
   */
  static providerAction() {
    return {
      name: "get_provider",
      description: "Read what one provider does: who it helps, which problems it takes and how, its cost, national lines, email, how to apply online and its official sources. Use it when the visitor asks about a provider by name or how to apply.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["provider"],
        properties: { provider: { type: "string", enum: PROVIDERS, description: "Which provider." } },
      },
      execute: async (args) => (await Directory.load()).getProvider(args.provider),
    };
  }

  /**
   * Describe reading who qualifies.
   *
   * :return: The action definition.
   */
  static qualifyAction() {
    return {
      name: "check_who_qualifies",
      description: "Read who qualifies for the Legal Aid Council's free help under the Legal Aid Act 2011: the income limit and its exceptions, the crimes and civil claims covered, and who helps without an income limit. Give monthly_income_naira only if the visitor stated it. It never decides a case.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: { monthly_income_naira: { type: "integer", minimum: 0, maximum: 1000000000, description: "The visitor's monthly income in naira, only if they gave it." } },
      },
      execute: async (args) => (await Directory.load()).whoQualifies(args.monthly_income_naira ?? null),
    };
  }

  /**
   * Describe reading the directory's own facts.
   *
   * :return: The action definition.
   */
  static infoAction() {
    return {
      name: "get_directory_info",
      description: "Read what this directory holds and does not hold, when and how its numbers were checked, and that it is independent. Use it when the visitor asks how current or trustworthy it is, or asks for something it does not have, such as a private lawyer.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => (await Directory.load()).info(),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export { SiteActions, PROBLEMS, PROVIDERS };
