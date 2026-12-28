// The runtime's settings fill in one model for a key and hide the rest in a text box. This shows the
// models a key can use as a plain list, and says at once when the provider refuses the key.
// Legal Aid Finder and Civic Library use the same file.

/**
 * The list of AI models under the key box.
 */
export class ModelChoice {
  /**
   * The model to start with for a provider, by host. The site's own model: one question needs several
   * calls to the AI, and slower models can run past the 90 seconds a message gets.
   */
  static PREFERRED = { "generativelanguage.googleapis.com": /^(?:models\/)?gemini-3\.5-flash-lite$/ };

  /**
   * Models in a provider's list that do not hold a conversation, or cannot call this site's tools.
   */
  static UNSUITABLE = /embed|tts|image|audio|speech|whisper|transcri|live|realtime|moderation|guard|safety|veo|imagen|lyria|aqa|gemma|robotics|computer|search|omni|dall|sora|instruct|babbage|davinci|nano-banana/i;

  /**
   * How long to wait after the last typed letter before asking the provider, in milliseconds.
   */
  static PAUSE_MS = 500;

  /**
   * Add the list to the settings.
   */
  constructor() {
    this.key = document.querySelector("#ns-key");
    this.model = document.querySelector("#ns-model");
    this.router = document.querySelector("#ns-router");
    this.setup = document.querySelector("#ns-profile");
    const keyLabel = this.key?.closest("label");
    if (!keyLabel || !this.model || !this.router) {
      return;
    }
    this.list = document.createElement("select");
    this.list.id = "model-choice";
    this.label = document.createElement("label");
    this.label.append("AI model", this.list);
    this.label.hidden = true;
    this.said = Object.assign(document.createElement("p"), { className: "model-said" });
    this.said.setAttribute("role", "status");
    keyLabel.after(this.label, this.said);
    this.list.addEventListener("change", this.choose.bind(this));
    this.key.addEventListener("input", this.later.bind(this, true));
    this.setup?.addEventListener("change", this.later.bind(this, false));
    this.model.addEventListener("input", (event) => event.isTrusted && this.match());
    // A key from an earlier visit: ask only when the settings are opened.
    this.key.closest("details")?.addEventListener("toggle", (event) => event.target.open && !this.asked && this.later(false));
  }

  /**
   * Look the models up once typing stops.
   *
   * :param fresh: Whether the key is new, so that the site's preferred model may be filled in.
   */
  later(fresh) {
    clearTimeout(this.timer);
    this.asked = "";
    this.label.hidden = true;
    this.said.textContent = "";
    this.timer = setTimeout(this.look.bind(this, fresh), ModelChoice.PAUSE_MS);
  }

  /**
   * Ask the provider which models the key can use. The key goes only to that provider, as it does
   * when a question is asked.
   *
   * :param fresh: Whether the key is new.
   */
  async look(fresh) {
    const key = this.key.value.trim();
    const router = this.router.value.trim().replace(/\/$/, "");
    if (key.length < 12 || !ModelChoice.isProvider(router)) {
      return;
    }
    const asked = `${router} ${key}`;
    this.asked = asked;
    this.said.textContent = "Checking the key";
    let response;
    let body = null;
    try {
      response = await fetch(`${router}/models`, { cache: "no-store", headers: { Authorization: `Bearer ${key}` } });
      body = await response.json();
    } catch {
      // Not every provider answers a page about its models. A question will show if the key works.
    }
    if (this.asked !== asked) {
      return;
    }
    if (response && !response.ok) {
      this.said.textContent = ModelChoice.refusal(new URL(router).host, response.status, body, key);
      return;
    }
    const names = ModelChoice.suitable(body, new URL(router).host);
    this.said.textContent = names.length ? "The key works. Choose a model, then select Save and start." : "";
    if (!names.length) {
      return;
    }
    const best = names[0];
    if (fresh && ModelChoice.isPreferred(best, new URL(router).host)) {
      this.fill(best);
    }
    this.names = names;
    this.best = ModelChoice.isPreferred(best, new URL(router).host) ? best : "";
    this.match();
    this.label.hidden = false;
  }

  /**
   * Draw the list with the chosen model selected.
   */
  match() {
    if (!this.names) {
      return;
    }
    const chosen = this.model.value.trim();
    const names = chosen && !this.names.includes(chosen) ? [...this.names, chosen] : this.names;
    this.list.replaceChildren(...names.map((name) => new Option(`${name.replace(/^models\//, "")}${name === this.best ? " (fast, used by this site)" : ""}`, name, false, name === chosen)));
    if (!chosen) {
      this.list.prepend(new Option("Choose a model", "", true, true));
    }
  }

  /**
   * Use the model picked in the list.
   */
  choose() {
    this.fill(this.list.value);
  }

  /**
   * Put a model in the runtime's own box, which it reads when the settings are saved.
   *
   * :param name: The model.
   */
  fill(name) {
    this.model.value = name;
    this.model.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /**
   * Tell whether an address is an outside provider's, not this site's own free AI.
   *
   * :param router: The provider's address.
   * :return: True when a visitor's key may go there.
   */
  static isProvider(router) {
    try {
      const url = new URL(router);
      return url.protocol === "https:" && !url.host.endsWith(".workers.dev");
    } catch {
      return false;
    }
  }

  /**
   * Whether a model is the one this site prefers from a provider.
   *
   * :param name: The model.
   * :param host: The provider's host.
   * :return: True when it is.
   */
  static isPreferred(name, host) {
    return Boolean(ModelChoice.PREFERRED[host]?.test(name));
  }

  /**
   * The models worth offering, with the preferred one first.
   *
   * :param body: The provider's reply.
   * :param host: The provider's host.
   * :return: Their names, in the provider's own spelling.
   */
  static suitable(body, host) {
    const names = (Array.isArray(body?.data) ? body.data : []).map((x) => x?.id).filter((x) => typeof x === "string" && x && !ModelChoice.UNSUITABLE.test(x));
    return [...new Set(names)].sort((a, b) => ModelChoice.isPreferred(b, host) - ModelChoice.isPreferred(a, host));
  }

  /**
   * Say why the provider refused the key, in its own words.
   *
   * :param host: The provider's host.
   * :param status: The HTTP status.
   * :param body: The reply.
   * :param key: The key, taken out of the reply if the provider repeats it.
   * :return: The words.
   */
  static refusal(host, status, body, key) {
    const error = (Array.isArray(body) ? body[0] : body)?.error;
    const reason = String(error?.message || (typeof error === "string" ? error : "")).split(key).join("[key removed]").slice(0, 200);
    return `${host} did not accept this key (${status}).${reason ? ` It said: "${reason}"` : ""}`;
  }
}
