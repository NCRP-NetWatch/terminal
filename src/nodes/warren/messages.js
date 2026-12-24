import { createComposer } from "../../ui/composer.js";
import { notesList } from "../../ui/dialog.js";
import { MESSAGE } from "../../rules/warren.js";

export function createDiscussion({ write, noteOf }) {
  const composer = createComposer();
  const post = ({ record = null, program = null, kind = MESSAGE }) => (text, clear) => write("warren_entry", { p_record: record, p_program: program, p_kind: kind, p_text: text }, clear);

  return {
    draw: ({ key, entries, placeholder, emptyText, posts }) => [
      ...(posts.length ? [composer.draw({ key, placeholder, actions: posts.map(([label, target]) => [label, post(target)]) })] : []),
      notesList(entries.map(noteOf), emptyText)
    ],
    reset: composer.reset
  };
}
