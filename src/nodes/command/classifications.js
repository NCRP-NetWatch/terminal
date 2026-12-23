import { button, cell, compose, countStrip, element, fillRows, part, tag } from "../../ui/dom.js";
import { plural } from "../../rules/format.js";

const LISTS = ["classifications", "classified"];
const usageOf = (row) => Object.values(row.usage).reduce((sum, count) => sum + count, 0);

export function createClassifications({ rootEl, rpc, can, lists }) {
  const catalogEl = part(rootEl, "catalog");
  const typesEl = part(rootEl, "types");
  const addEl = part(rootEl, "add");
  let data = null;
  let notice = "Loading classifications…";

  const canEdit = () => can("classifications.manage");
  const editTag = (list, row, label = row.label, tone = row.tone) => tag({ label, tone, ...(canEdit() && { onClick: () => void lists.edit(list, row.key), ariaLabel: `Edit ${label}` }) });
  const typeLabel = (key) => data.record_types.find(({ value }) => value === key)?.label ?? key;

  function render() {
    addEl.hidden = !canEdit();
    const classes = data?.classifications ?? [];
    const markingOf = (key) => classes.find((row) => row.key === key);
    countStrip([["Classifications", classes.filter((row) => !row.retired).length], ["Retired", classes.filter((row) => row.retired).length], ["Records classified", classes.reduce((sum, row) => sum + usageOf(row), 0)]], part(rootEl, "stats"));
    fillRows(catalogEl, classes.map((row) => compose("tr", "",
      cell(editTag("classifications", row)),
      cell(compose("div", "ledger-name", element("span", "", row.audience), element("small", "", row.retired ? "Retired" : `Level ${row.level} · ${row.code}`))),
      cell(row.applies_to.length ? row.applies_to.map(typeLabel).join(", ") : "—"),
      cell(plural(usageOf(row), "record"), "ledger-fit")
    )), notice || "No classifications on file.");
    fillRows(typesEl, (data?.classified ?? []).map((row) => compose("tr", "",
      cell(element("strong", "", row.label)),
      cell(markingOf(row.default) ? editTag("classified", row, markingOf(row.default).label, markingOf(row.default).tone) : canEdit() ? button("Unclassified", () => void lists.edit("classified", row.key)) : "Unclassified"),
      cell(row.optional ? "Optional" : "Required", "ledger-fit")
    )), notice || "No record types on file.");
  }

  let generation = 0;
  async function load() {
    const current = ++generation;
    const result = await rpc("config_rows", { p_lists: LISTS });
    if (current !== generation) return;
    data = result;
    notice = "";
    render();
  }

  addEl.addEventListener("click", () => void lists.edit("classifications", null));

  return {
    render: () => load().catch((error) => { notice = `Could not load classifications. ${error.message}`; render(); }),
    reset() {
      generation++;
      data = null;
      notice = "Loading classifications…";
      render();
    }
  };
}
