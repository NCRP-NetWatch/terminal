import { button } from "../../ui/dom.js";
import { createManual } from "../../ui/manual.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { CHARTER, charterSource } from "../../rules/warren.js";

export function createCharter({ rootEl, rpc, getAccess, program, forms, open, markOf }) {
  let loadId = 0;
  const manual = createManual({
    rootEl,
    key: "charter",
    title: "charter",
    missing: "The charter is not on file.",
    getAccess,
    openNode: (id) => open(id),
    clearanceOf: markOf,
    tools: ({ record }) => [record.can_edit && button("Edit", () => forms.openDocument(record))]
  });

  async function load() {
    const id = ++loadId;
    const { kinds, records, codes } = program();
    if (!kinds.size) return;
    const row = records.find((entry) => entry.kind === CHARTER);
    if (!row) return manual.update();
    const record = await rpc("warren_record", { p_id: row.id });
    if (id !== loadId) return;
    const facts = [["Record", record.code], ["Status", codes.of("document_status", record.status).label], [kinds.get(row.kind).spec.lead, record.lead_name ?? "Unassigned"], ["Filed", getWorldDateLabel(record.created_at)], ["Revised", getWorldDateLabel(record.updated_at)]];
    manual.update({ id: record.id, title: record.title, updated_at: record.updated_at, body: charterSource(record, facts), record });
  }

  return {
    render() {
      manual.show();
      return load().catch((error) => manual.fail(`Could not open the charter. ${error.message}`));
    },
    async popup(code) {
      await load();
      return manual.popup(code);
    },
    hide: manual.hide,
    reveal() {},
    focus() {},
    reset() {
      loadId += 1;
      manual.reset();
    }
  };
}
