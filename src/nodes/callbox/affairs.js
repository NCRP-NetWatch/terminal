import { blockHeading } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { agreementCode, agreementTitle, reviewDue } from "../../rules/agreements.js";
import { createRelationships } from "./relationships.js";
import { createAgreements } from "./agreements.js";

const EMPTY = { codes: createCodeBook(), agreements: [], groups: [], agents: [], notice: "Loading agreements…" };

export function createAffairs({ documents, paperwork, getAccess, sections, openAgreement, dialog, rpc, can, text, peer, ensure, open, openLetter, composeLetter }) {
  let data = EMPTY;
  let loadId = 0;

  async function refresh() {
    if (!can("affairs.view")) return;
    const id = ++loadId;
    const next = await rpc("external_affairs");
    if (id !== loadId) return;
    data = { ...next, codes: createCodeBook(next.codes), notice: "" };
    agreements.render();
    relationships.render();
  }

  const write = (name, ...args) => writer(rpc, () => name === "reclassify" || name === "callbox_agreement_remove"
    ? Promise.all([refresh(), documents.load(), paperwork.load()]) : refresh())(name, ...args);

  async function openGroup(group) {
    await ensure("watchtower");
    const intel = peer("watchtower").intel;
    const current = intel.groupById(group.id);
    if (current) intel.openGroup(current);
  }
  async function openTarget(id) {
    await ensure("watchtower");
    const intel = peer("watchtower").intel;
    const record = intel.findTargetById(id);
    if (record) intel.openTarget(record);
  }
  const agreements = createAgreements({ paperwork, getAccess, rootEl: sections.agreements, dialog, can, text, write, getData: () => data, openLetter, composeLetter, openGroup, openTarget });
  const relationships = createRelationships({ rootEl: sections.relationships, getData: () => data, getAccess, paperwork, agreements, openAgreement });
  const agreementNote = (row) => ({ title: agreementTitle(row), text: row.purpose ?? "", meta: data.codes.label("agreement_status", row.status), onOpen: () => { dialog.close(); open("callbox", "agreements"); agreements.reveal(row.id); }, openLabel: `Open ${agreementCode(row.id)}` });
  const visible = (keep) => can("affairs.view") ? data.agreements.filter(keep) : [];
  const groupBlock = (group) => {
    const rows = visible((row) => row.group_id === group.id);
    return rows.length ? [blockHeading("AGREEMENTS"), notesList(rows.map(agreementNote), "")] : [];
  };
  const targetBlock = (target) => visible((row) => row.id === target.agreement_id).map((row) => ({ type: "notes", heading: "Protective agreement", notes: [agreementNote(row)] }));

  return {
    connect() {
      const intel = peer("watchtower")?.intel;
      intel?.extend("group", { load: refresh, blocks: groupBlock });
      intel?.extend("target", { blocks: targetBlock });
    },
    load: refresh,
    render: agreements.render,
    showRelationships: relationships.render,
    reveal: agreements.reveal,
    options: () => visible(() => true).map((row) => ({ value: String(row.id), label: agreementTitle(row), classification: row.classification })),
    pending: () => data === EMPTY ? undefined : visible(reviewDue).length,
    reset() { loadId++; data = EMPTY; agreements.reset(); relationships.reset(); }
  };
}
