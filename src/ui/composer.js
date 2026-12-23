import { button, compose, element, statusLine, writeTo } from "./dom.js";
import { attempt } from "./forms.js";
import { ENTRY_LIMIT } from "../rules/markdown.js";

export function createComposer() {
  const drafts = new Map();
  const lines = new Map();

  function draw({ key, placeholder, actions, maxLength = ENTRY_LIMIT }) {
    const input = Object.assign(element("textarea"), { name: "message", rows: 3, maxLength, placeholder, value: drafts.get(key) ?? "" });
    const message = lines.get(key) ?? statusLine();
    lines.set(key, message);
    const say = writeTo(message);
    input.setAttribute("aria-label", placeholder);
    input.addEventListener("input", () => drafts.set(key, input.value));
    const send = (run) => async () => {
      if (!input.value.trim()) return say("Write an entry first.");
      const sent = await attempt(controls, say, "Posting…", "Not posted.", () => run(input.value.trim(), () => {
        drafts.delete(key);
        input.value = "";
      }));
      if (!sent) return;
      say(sent.result ?? "");
      for (const control of controls) control.disabled = false;
    };
    const controls = actions.map(([label, run], index) => button(label, send(run), index ? "" : "button-primary"));
    return compose("div", "message-box", input, compose("div", "form-actions", ...controls, message));
  }

  return { draw, reset: () => [drafts, lines].forEach((map) => map.clear()) };
}
