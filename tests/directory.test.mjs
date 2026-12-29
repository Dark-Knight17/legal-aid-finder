// Run with: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Directory } from "../js/directory.js";
import { SiteActions, PROBLEMS, PROVIDERS } from "../site-actions.js";
import { PhoneLinks } from "../js/phone-links.js";
import { AnswerCheck } from "../js/answer-check.js";
import { AnswerNotice } from "../site.js";

const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url)));
const directory = new Directory(read("data/directory.json"), read("data/providers.json"));

test("every state has a Legal Aid Council and a Human Rights Commission office", () => {
  assert.equal(directory.states.length, 37);
  for (const { name } of directory.states) {
    const ids = directory.findHelp(name).helpers.map((h) => h.provider_id);
    assert.ok(ids.includes("legal_aid_council") && ids.includes("human_rights_commission"), name);
    assert.equal(ids.includes("lagos_public_defender"), name === "Lagos");
  }
});

test("every problem finds help everywhere, always with a number to call", () => {
  for (const { name } of directory.states) {
    for (const problem of PROBLEMS) {
      const found = directory.findHelp(name, problem);
      assert.ok(found.ok && found.helpers.length, `${name} ${problem}`);
      for (const helper of found.helpers) {
        assert.ok(helper.why && (Directory.canCall(helper) || helper.line_note), `${name} ${problem} ${helper.provider}`);
        for (const office of helper.offices) {
          assert.ok(office.phones.length || office.no_number);
        }
      }
    }
  }
});

test("a town finds its state, and its own office first", () => {
  assert.equal(directory.resolvePlace("I live in Warri"), "Delta");
  assert.equal(directory.resolvePlace("Port Harcourt"), "Rivers");
  assert.equal(directory.resolvePlace("Abuja"), "FCT");
  assert.equal(directory.resolvePlace("Nasarawa State"), "Nasarawa");
  assert.equal(directory.findHelp("Warri, Delta", "arrest").helpers[0].offices[0].town, "Warri");
});

test("a name in two states is asked about, not guessed", () => {
  const found = directory.findHelp("Surulere");
  assert.equal(found.ok, false);
  assert.deepEqual(found.states, ["Lagos", "Oyo"]);
  assert.equal(directory.resolvePlace("Surulere, Lagos"), "Lagos");
  assert.equal(directory.findHelp("Atlantis").ok, false);
});

test("the Commission is not offered as a defence lawyer", () => {
  assert.ok(!directory.findHelp("Kano", "criminal_charge").helpers.some((h) => h.provider_id === "human_rights_commission"));
  assert.equal(directory.findHelp("Kano", "rights_violation").helpers[0].provider_id, "human_rights_commission");
});

test("abuse goes first to a line that answers day and night, in every state", () => {
  const ids = (state) => directory.findHelp(state, "violence").helpers.map((h) => h.provider_id);
  assert.equal(ids("Lagos")[0], "lagos_violence_agency");
  for (const { name } of directory.states) {
    const [first] = directory.findHelp(name, "violence").helpers;
    assert.match(first.national_lines[0].hours, /day and night/, name);
    assert.ok(first.offices.length || first.no_office_note, name);
    assert.ok(ids(name).includes("naptip"), name);
    assert.equal(ids(name).includes("lagos_violence_agency"), name === "Lagos");
  }
  assert.ok(!directory.findHelp("Lagos", "arrest").helpers.some((h) => ["naptip", "lagos_violence_agency"].includes(h.provider_id)));
  assert.equal(directory.nationalLines("violence")[0].id, "lagos_violence_agency");
});

test("abuse at home is recognised in a visitor's words, but not a beating by the police", () => {
  for (const text of ["My husband beats me", "My husband dey beat me", "my wife's father is threatening me", "I was beaten by my boyfriend", "My uncle was touching my daughter", "she was raped"]) {
    assert.equal(AnswerCheck.problemOf([text]), "violence", text);
  }
  for (const text of ["A policeman beat me in Kano", "My brother was beaten by police", "My brother was arrested in Lagos", "My landlord locked me out", "my mother was hit by a car"]) {
    assert.equal(AnswerCheck.problemOf([text]), "", text);
  }
});

test("no address the site makes names abuse", () => {
  assert.equal(directory.findHelp("Borno", "violence").page_link, "#borno");
  assert.equal(directory.findHelp("Borno", "arrest").page_link, "#borno/arrest");
});

test("a report by email names nobody when the problem is abuse", async () => {
  const { App } = await import("../js/app.js");
  assert.match(decodeURIComponent(App.reportAddress("a@b.c", "NAPTIP", "Kano", "arrest")), /NAPTIP, Kano/);
  assert.doesNotMatch(decodeURIComponent(App.reportAddress("a@b.c", "NAPTIP", "Kano", "violence")), /NAPTIP|Kano|viol|abuse/i);
});

test("a provider whose lines do not connect is never the first to call", () => {
  assert.ok(directory.numbers.has("08000027352"), "the line that was answered is listed");
  assert.ok(!directory.numbers.has("08000067352"), "the line that did not connect is not");
  const provider = directory.provider("lagos_public_defender");
  const { lines } = provider;
  try {
    Object.assign(provider, { lines: [], line_note: "Its lines did not connect." });
    for (const { id } of directory.problems) {
      const { helpers } = directory.findHelp("Lagos", id);
      assert.ok(Directory.canCall(helpers[0]), id);
      const defender = helpers.find((h) => h.provider_id === "lagos_public_defender");
      assert.ok(!defender || (defender === helpers.at(-1) && defender.line_note), id);
    }
    assert.ok(directory.nationalLines()[0].lines.length);
  } finally {
    provider.lines = lines;
    delete provider.line_note;
  }
});

test("the services for Lagos only are offered in Lagos only, and after the national ones before a state is known", () => {
  const local = directory.providers.filter((p) => p.covers === "Lagos State only").map((p) => p.id);
  assert.equal(local.length, 8);
  for (const { name } of directory.states) {
    for (const { id } of directory.problems) {
      const found = directory.findHelp(name, id).helpers.map((h) => h.provider_id);
      assert.ok(name === "Lagos" || !found.some((x) => local.includes(x)), `${name} ${id}`);
    }
  }
  assert.ok(!local.includes(directory.nationalLines("consumer")[0].id));
  const ids = (problem) => directory.findHelp("Lagos", problem).helpers.map((h) => h.provider_id);
  assert.equal(ids("violence")[1], "lagos_mirabel_centre");
  assert.ok(ids("rights_violation").at(-1) === "lagos_police_complaints" && ids("arrest").at(-1) === "lagos_police_complaints");
  assert.equal(directory.calledOn("0815 577 0000"), "29 December 2026");
  for (const problem of ["housing", "work", "money", "family"]) {
    assert.ok(ids(problem).includes("lagos_mediation_bureau"), problem);
  }
  assert.ok(!ids("violence").includes("lagos_mediation_bureau"), "nobody is sent to settle with an abuser");
  assert.deepEqual(ids("violence").slice(0, 3), ["lagos_violence_agency", "lagos_mirabel_centre", "lagos_women_lawyers"]);
  assert.equal(directory.findHelp("Oshodi", "housing").helpers.find((h) => h.provider_id === "lagos_mediation_bureau").offices[0].name, "Oshodi office");
});

test("a number that failed when called is given nowhere, and one that was answered is named", () => {
  for (const phone of directory.calls.failed) {
    assert.ok(!directory.numbers.has(phone), phone);
  }
  for (const phone of Object.keys(directory.calls.answered)) {
    assert.ok(directory.numbers.has(phone), phone);
  }
  assert.ok(directory.findHelp("Lagos", "arrest").helpers[0].answered_when_called.includes("0800 002 7352, on 28 December 2026"));
  for (const { name } of directory.states) {
    assert.ok(Directory.canCall(directory.findHelp(name).helpers.find((h) => h.provider_id === "human_rights_commission")), name);
  }
});

test("an X account is given only with its proof, and the hacked one is warned about", () => {
  for (const { id, x } of directory.providers.filter((p) => p.x)) {
    assert.equal(x.url, `https://x.com/${x.handle}`, id);
    assert.match(x.how_checked, /own website.*(?:has X's tick|read its recent posts)/, id);
  }
  const rights = directory.findHelp("Kano", "rights_violation").helpers[0];
  assert.equal(rights.x, undefined);
  assert.match(rights.x_warning, /hacked/);
});

test("income is compared with the Act's limits, without deciding the case", () => {
  assert.match(directory.whoQualifies(70000).income_reading, /within the usual income limit/);
  assert.match(directory.whoQualifies(70001).income_reading, /exceptional circumstances/);
  assert.match(directory.whoQualifies(700001).income_reading, /contributes/);
  assert.equal(directory.whoQualifies().income_reading, null);
});

test("every number is a whole Nigerian number", () => {
  for (const number of directory.numbers) {
    assert.match(number, /^(0[789]\d{9}|6472|627|112)$/);
  }
});

test("a number the assistant writes is linked only if the directory has it", () => {
  const parts = PhoneLinks.parts("Call 0805 989 0539, +234 805 989 0539, 627 or 0805 989 0538. You earn ₦60,000; Section 112.", directory.numbers).filter((p) => p.number);
  assert.deepEqual(parts.map((p) => [p.number, p.known]), [["08059890539", true], ["08059890539", true], ["627", true], ["08059890538", false]]);
  const text = "Lines: 0800 006 7352 / 0800 002 7352.";
  assert.equal(PhoneLinks.parts(text, directory.numbers).map((p) => p.text).join(""), text);
});

test("an answer that stopped early is noticed", () => {
  assert.equal(AnswerNotice.isCut("length", "Call"), true);
  assert.equal(AnswerNotice.isCut("stop", "Call first."), false);
});

test("the actions, the manifest and the data agree", () => {
  assert.deepEqual(SiteActions.all().map((a) => a.name), read("agent-manifest.json").actions.agentTools);
  assert.deepEqual(PROBLEMS, directory.problems.map((p) => p.id));
  assert.deepEqual(PROVIDERS, directory.providers.map((p) => p.id));
  assert.ok(SiteActions.all().every((a) => a.effect === "read"));
});

/**
 * An AnswerCheck without a page.
 */
function answerCheck() {
  const check = Object.create(AnswerCheck.prototype);
  check.directory = directory;
  check.addresses = directory.offices.map((o) => AnswerCheck.words(o.address)).join(" | ");
  return check;
}

test("answers the model made up are caught, as seen on the live site", () => {
  const check = answerCheck();
  for (const text of [
    "Call the Legal Aid Council on 0803 617 3866.",
    "National line: 0800-6474-2867.",
    "Phone: 09-2905470",
    "Address: No. 11, Kaura Namoda Street, Area 3, Garki.",
    "Abuja office: Plot 1089, Cadastral Zone A00.",
  ]) {
    assert.equal(check.isUnsafe(text, true), true, text);
  }
  assert.equal(check.isUnsafe("Their office is at High Court Complex, Damaturu.", false), true);
});

test("every real office passes the check", () => {
  const check = answerCheck();
  for (const o of directory.offices) {
    const text = `${o.town}: ${o.address}. Call ${o.phones.map(Directory.spaced).join(" or ")}, checked on 2026-12-23. Income limit ₦70,000.`;
    assert.equal(check.isUnsafe(text, true), false, text);
  }
  assert.equal(check.isUnsafe("Which state are you in? If you are in danger, call 112.", false), false);
});

test("the state for the replacement answer comes from what the visitor wrote", () => {
  const check = answerCheck();
  assert.equal(check.stateOf(["My husband is beating me right now, I am in Damaturu"]), "Yobe");
  assert.equal(check.stateOf(["and a private lawyer?", "I live in Aba"]), "Abia");
  assert.equal(check.stateOf(["Can you sing me a song? I need to go to court"]), null);
});

test("an error from the AI is told in plain words", async () => {
  const { ChatManners } = await import("../js/chat-manners.js");
  assert.equal(ChatManners.trouble("⚠️ LLM 429: Today's free allowance on this site is used up.").retry, false);
  assert.match(ChatManners.trouble("⚠️ LLM 503: The free AI model is very busy right now.").text, /very busy/);
  assert.match(ChatManners.trouble("⚠️ Could not reach https://example.org (CORS)").text, /Check your connection/);
});

test("a bad product or charge goes to the consumer commission, from the state's own office or its zone's", () => {
  for (const { name, zone } of directory.states) {
    const [first] = directory.findHelp(name, "consumer").helpers;
    assert.equal(first.provider_id, name === "Lagos" ? "lagos_consumer_agency" : "consumer_commission", name);
    assert.ok(first.offices.length, name);
    for (const office of directory.officesFor("consumer_commission", name).filter((o) => o.serves)) {
      assert.equal(office.zone, zone, name);
    }
  }
  const offices = (state) => directory.findHelp(state, "consumer").helpers[0].offices.map((o) => [o.town, Boolean(o.note)]);
  assert.deepEqual(offices("Enugu"), [["Awka", true]]);
  assert.deepEqual(offices("Kaduna"), [["Kaduna", false]]);
  assert.deepEqual(offices("Yobe"), [["Bauchi", true]]);
  assert.ok(!directory.findHelp("Lagos", "arrest").helpers.some((h) => h.provider_id === "consumer_commission"));
});

test("nobody is said to have answered a number that was never answered, as seen on the live site", () => {
  const fix = (text, before = "") => AnswerCheck.trueClaims(text, before, directory).trim();
  assert.equal(fix("Call 0803 453 7752. Office address: 2nd Floor, Benin City. Someone answered this number on 18 December 2026. This help is mainly for people who cannot afford a lawyer."),
    "Call 0803 453 7752. Office address: 2nd Floor, Benin City. This help is mainly for people who cannot afford a lawyer.");
  assert.equal(fix("You can also try 0703 191 5990 or 0903 043 6616. Someone answered the Kaduna State office number on 23 December 2026.", "Call the office at 0803 466 4326.\n"), "You can also try 0703 191 5990 or 0903 043 6616.");
  assert.equal(fix("Call 0805 989 0539 (someone answered on 28 December 2026)."), "Call 0805 989 0539.");
  const kept = "Call 0803 309 4558 (someone answered this number on 28 December 2026).";
  assert.equal(fix(kept), kept);
  assert.equal(fix("Someone answered this number on 3 December 2026.", "FIDA Lagos: 0805 702 7545\n"), "Someone answered this number on 29 December 2026.");
  assert.equal(fix("If nobody answers, go to the office."), "If nobody answers, go to the office.");
  assert.equal(AnswerCheck.problemOf(["a loan app is telling all my contacts that I am a thief"]), "consumer");
});
