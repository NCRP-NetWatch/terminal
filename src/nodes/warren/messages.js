import { button, compose, element, statusLine, writeTo } from "../../ui/dom.js";
import { attempt } from "../../ui/forms.js";
import { notesList } from "../../ui/dialog.js";
import { ENTRY_LIMIT } from "../../rules/markdown.js";
import { MESSAGE, NOTICE } from "../../rules/warren.js";

export function createDiscussion({ can, write, noteOf }) {
  const drafts = new Map();

  function box(record, placeholder, canNotify) {
    const input = Object.assign(element("textarea"), { name: "message", rows: 3, maxLength: ENTRY_LIMIT, placeholder, value: drafts.get(record) ?? "" });
    const message = statusLine();
    input.setAttribute("aria-label", placeholder);
    input.addEventListener("input", () => drafts.set(record, input.value));
    const send = async (kind) => {
      const say = writeTo(message);
      if (!input.value.trim()) return say("Write a message first.");
      await attempt(controls, say, "Posting…", "Not posted.", () => write("warren_entry", { p_record: record, p_kind: kind, p_text: input.value }, () => {
        drafts.delete(record);
        input.value = "";
      }));
    };
    const controls = [button("Post", () => void send(MESSAGE), "button-primary"), ...(canNotify ? [button("Post as notice", () => void send(NOTICE))] : [])];
    return compose("div", "message-box", input, compose("div", "form-actions", ...controls, message));
  }

  return {
    draw: ({ record = null, entries, placeholder, emptyText, canNotify = false }) => [can("warren.write") && box(record, placeholder, canNotify), notesList(entries.map(noteOf), emptyText)].filter(Boolean),
    reset: () => drafts.clear()
  };
}
