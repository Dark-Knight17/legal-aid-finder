// The rows under the chat that open: who sees the messages, and how the assistant works, which holds
// the AI settings and the agents' steps.
// Civic Library uses the same file.

/**
 * Opens and closes the runtime's step-by-step view of the agents from a row that always stays.
 *
 * The runtime has its own "Developer" button for this, but it only makes sense to developers, and
 * it shares a header that is hidden with the view, so closing the view would remove the button too.
 */
export class AgentSteps {
  /**
   * Add the row, and keep it in step with the runtime, which also opens the view for ?dev=1.
   */
  constructor() {
    this.app = document.querySelector("#agent-app");
    this.button = Object.assign(document.createElement("button"), { type: "button", className: "steps", textContent: "Agent steps" });
    this.button.setAttribute("aria-controls", "agent-steps");
    this.button.addEventListener("click", this.toggle.bind(this));
    const rows = document.querySelector("#agent-app .small-print");
    this.how = document.querySelector("#how-it-works");
    this.how.append(this.button);
    this.update();
    // A visitor who must add a key, or who followed a link to the steps, sees them at once.
    this.how.open = this.open || this.app.hasAttribute("data-needs-key");
    this.how.addEventListener("toggle", () => {
      if (!this.how.open && this.open) {
        // The steps belong to this row, so they close with it.
        this.toggle();
      }
    });
    // When the runtime opens the settings, to ask for a key or a model, the row around them opens too.
    this.how.querySelector("details")?.addEventListener("toggle", (event) => {
      if (event.target.open) {
        this.how.open = true;
      }
    });
    AgentSteps.fold("#ns-graph h3", "ns-nodes");
    AgentSteps.fold("#ns-log h3", "ns-rows");
    for (const row of rows.querySelectorAll("details")) {
      row.addEventListener("toggle", () => row.open && AgentSteps.reveal(row, "nearest"));
    }
  }

  /**
   * Tell whether the view is open.
   */
  get open() {
    return this.app.dataset.dev === "true";
  }

  /**
   * Open or close the view with the runtime's own button, which also remembers the choice.
   */
  toggle() {
    document.querySelector("#ns-devtoggle").click();
    this.update();
    if (this.open) {
      AgentSteps.reveal(this.button, "start");
      return;
    }
    // Without this, reloading the page would open the view again.
    const address = new URL(location.href);
    address.searchParams.delete("dev");
    history.replaceState(history.state, "", address);
  }

  /**
   * Show on the row whether the view is open.
   */
  update() {
    this.button.setAttribute("aria-expanded", String(this.open));
  }

  /**
   * Let one panel of the view fold away under its heading, so the other can be read on its own.
   *
   * :param heading: The selector of the panel's heading.
   * :param id: The id of the part that folds.
   */
  static fold(heading, id) {
    const title = document.querySelector(heading);
    const part = document.getElementById(id);
    if (!title || !part) {
      return;
    }
    const button = Object.assign(document.createElement("button"), { type: "button", className: "fold", textContent: title.textContent });
    button.setAttribute("aria-controls", id);
    button.setAttribute("aria-expanded", "true");
    button.addEventListener("click", () => {
      part.hidden = !part.hidden;
      button.setAttribute("aria-expanded", String(!part.hidden));
    });
    title.replaceChildren(button);
  }

  /**
   * Scroll what was just opened into view.
   *
   * :param element: The element.
   * :param block: Where it should end up: "start", or "nearest" to move only as far as needed.
   */
  static reveal(element, block) {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block, behavior: calm ? "auto" : "smooth" });
  }
}
