import { blockHeading } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { agreementCode, agreementTitle, isActive, reviewDue } from "../../rules/agreements.js";
import { createExternal } from "./external.js";

const EMPTY = { codes: createCodeBook(), agreements: [], groups: [], targets: [], agents: [], notice: "Loading agreements…" };

export function createAffairs({ documents, paperwork, personnel, getAccess, rootEl, dialog, rpc, can, peer, openGroup, openTarget, openRecord, openLetter, composeLetter }) {
  let data = EMPTY;
  let loadId = 0;

  async function refresh() {
    if (!can("affairs.view")) return;
    const id = ++loadId;
    const next = await rpc("commission_affairs");
    if (id !== loadId) return;
    data = { ...next, codes: createCodeBook(next.codes), notice: "" };
    external.render();
  }

  const write = (name, ...args) => writer(rpc, () => name === "reclassify" || name === "record_remove"
    ? Promise.all([refresh(), documents.load(), paperwork.load()]) : refresh())(name, ...args);

  const external = createExternal({ paperwork, personnel, getAccess, rootEl, dialog, can, write, getData: () => data, openLetter, composeLetter, openGroup, openTarget });
  const agreementNote = (row) => ({ title: agreementTitle(row), text: row.purpose ?? "", meta: data.codes.label("agreement_status", row.status), onOpen: () => openRecord(row.id, "commission", "external"), openLabel: `Open ${agreementCode(row.id)}` });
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
    render: external.render,
    rows: () => visible(() => true),
    assignments: (id) => can("affairs.view") ? [{ heading: "AGREEMENTS", notes: visible((row) => row.lead === id && isActive(row)).map(agreementNote), open: external.responsibilities(id) }] : [],
    options: () => visible(() => true).map((row) => ({ value: String(row.id), label: agreementTitle(row), classification: row.classification })),
    pending: () => data === EMPTY ? undefined : visible((row) => reviewDue(row) || (can("affairs.manage") && row.lead_lapsed)).length,
    reset() { loadId++; data = EMPTY; external.reset(); }
  };
}
