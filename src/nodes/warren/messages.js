import { createComposer } from "../../ui/composer.js";
import { notesList } from "../../ui/dialog.js";
import { MESSAGE, NOTICE } from "../../rules/warren.js";

export function createDiscussion({ can, write, noteOf }) {
  const composer = createComposer();
  const post = (record, kind) => (text, clear) => write("warren_entry", { p_record: record, p_kind: kind, p_text: text }, clear);

  return {
    draw: ({ record = null, entries, placeholder, emptyText, canNotify = false }) => [
      ...(can("warren.write") ? [composer.draw({ key: record, placeholder, actions: [["Post", post(record, MESSAGE)], ...(canNotify ? [["Post as notice", post(record, NOTICE)]] : [])] })] : []),
      notesList(entries.map(noteOf), emptyText)
    ],
    reset: composer.reset
  };
}
