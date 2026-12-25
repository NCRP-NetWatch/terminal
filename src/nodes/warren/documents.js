import { button, named, part } from "../../ui/dom.js";
import { keepRecord } from "../../ui/navigation.js";
import { setOptions } from "../../ui/fields.js";
import { createManual } from "../../ui/manual.js";
import { createSection } from "../../ui/sections.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { DIRECTIVE, DOCUMENT, documentSource, listedIn, mayFile } from "../../rules/warren.js";

async function readDocument(row, { program, rpc }) {
  const { kinds, codes } = program();
  const record = await rpc("warren_record", { p_id: row.id });
  const facts = [["Record", record.code], ["Filed for", row.filed], ["Status", codes.of("document_status", record.status).label], ...(record.lead_name ? [[kinds.get(DOCUMENT).spec.lead, record.lead_name]] : []), ["Filed", getWorldDateLabel(record.created_at)], ["Revised", getWorldDateLabel(record.updated_at)]];
  return { id: record.id, title: record.title, updated_at: record.updated_at, body: documentSource(record, facts), record };
}

const readerOf = ({ getAccess, open, markOf }, options) => createManual({ getAccess, openNode: (id) => open(id), clearanceOf: ({ record }) => getAccess().marks.of(record.classification) ?? markOf(record.program), ...options });

export function createDirective(shared) {
  const cited = readerOf(shared, { rootEl: createSection({ section: "directive", heading: "Directive" }, named("div", "manual")), key: "warren-directive", title: "directive", missing: "The directive is not on file.", tools: () => [] });
  return {
    async popup(code) {
      const row = shared.program().records.find((record) => record.type === DIRECTIVE);
      if (!row) return null;
      cited.update(await readDocument(row, shared));
      return cited.popup(code);
    },
    reset: cited.reset
  };
}

export function createDocuments({ rootEl, scope, ...shared }) {
  const { can, program, forms } = shared;
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  let loadId = 0;
  let selected = "";
  const tools = ({ record }) => record.can_edit ? [button("Edit", () => forms.openDocument(record)), button("Edit details", () => forms.openRecord(DOCUMENT, { record })), button("Change status", () => forms.openStatus(record))] : [];
  const manual = readerOf(shared, { rootEl, key: "warren-document", title: "document", missing: "No document is on file.", tools });

  const documents = () => program().records.filter((record) => record.kind === DOCUMENT).filter(listedIn(scope)).toSorted((a, b) => Number(b.type === DIRECTIVE) - Number(a.type === DIRECTIVE) || Number(a.closed) - Number(b.closed) || a.title.localeCompare(b.title));

  async function load() {
    const id = ++loadId;
    if (!program().kinds.size) return;
    const rows = documents();
    const row = rows.find((entry) => String(entry.id) === selected) ?? rows[0];
    addEl.hidden = !mayFile(program(), can, DOCUMENT, scope);
    viewEl.parentElement.hidden = rows.length < 2;
    setOptions(viewEl, rows.map((entry) => ({ value: String(entry.id), label: entry.title })));
    if (!row) return manual.update();
    viewEl.value = String(row.id);
    const document = await readDocument(row, shared);
    if (id === loadId) manual.update(document);
  }

  function render() {
    manual.show();
    return load().catch((error) => manual.fail(`Could not open the document. ${error.message}`));
  }

  const select = (id) => { selected = String(id ?? ""); };
  keepRecord(rootEl, { select, focus: () => viewEl.focus(), record: () => selected ? { key: selected, label: program().byId.get(Number(selected))?.code ?? "" } : null });
  viewEl.addEventListener("change", () => { select(viewEl.value); scrollTo({ top: 0, behavior: "instant" }); render(); });
  addEl.addEventListener("click", () => forms.openRecord(DOCUMENT, { program: scope }));

  return {
    render,
    hide: manual.hide,
    reset() {
      loadId += 1;
      selected = "";
      manual.reset();
    }
  };
}
