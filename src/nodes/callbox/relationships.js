import { agreementCode, relationships, reviewDue } from "../../rules/agreements.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { compareText, plural, textMatcher } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { actionBar, blockHeading, codedPick, compose, countStrip, element, marking, part, readout, recordHead } from "../../ui/dom.js";
import { timeline } from "../../ui/dialog.js";
import { createPicker } from "../../ui/navigation.js";

export function createRelationships({ rootEl, getData, getAccess, paperwork, agreements, openAgreement, openLetter, composeLetter }) {
  const search = part(rootEl, "search");
  const add = part(rootEl, "add");
  const detail = part(rootEl, "detail");
  const picker = createPicker({ keyOf: (party) => party.key, onPick: show });
  const standing = (row) => getData().codes.of("agreement_status", row.status).label;
  const mark = (row) => marking(getAccess().classification(row.classification));
  add.addEventListener("click", () => agreements.file());

  function entry({ row, at, note, letter, report }) {
    const title = letter?.title ?? report?.title ?? getData().codes.of("agreement_log", note.kind).label;
    const meta = [agreementCode(row.id), letter && "Letter", report && paperCode(report.id), note?.details?.with].filter(Boolean).join(" · ");
    return { title, addedAt: at, meta, text: note?.text, author: note?.author ?? report?.author.name,
      visual: report ? paperwork.marked(report.classification, report.parent_mark) : mark(row), openLabel: "Open " + title,
      onOpen: () => letter ? openLetter(letter.id) : report ? paperwork.read(report) : openAgreement(row.id) };
  }

  function agreement(row) {
    const access = getAccess();
    const due = reviewDue(row);
    const pick = codedPick({ title: row.title, code: agreementCode(row.id), tone: due ? "warning" : undefined,
      detail: [standing(row), row.lead_name || "No liaison", row.contact, row.review_on && (due ? "Review due " : "Review ") + getWorldDateLabel(row.review_on)].filter(Boolean).join(" · ") });
    pick.addEventListener("click", () => openAgreement(row.id));
    const actions = [];
    if (access.can("affairs.manage")) actions.push(["Log contact", () => agreements.contact(row)], [row.lead ? "Edit agreement" : "Assign liaison", () => agreements.edit(row)]);
    if (access.can("letters.write")) actions.push(["Write letter", () => composeLetter(row.id)]);
    return compose("section", "stack party-agreement", mark(row), pick, ...actionBar(actions),
      paperwork.contextBar("agreement", row.id, agreementCode(row.id) + " · " + row.party, { parentMark: row.classification, actionsOnly: true }));
  }

  function show(party) {
    detail.replaceChildren();
    detail.hidden = !party;
    if (!party) return;
    const recent = party.events[0];
    const link = getAccess().can("affairs.manage") && ["New agreement", () => agreements.file(party.name)];
    detail.append(
      recordHead({ icon: "callbox", kicker: "EXTERNAL AFFAIRS", title: party.name,
        meta: recent ? "Last activity " + getWorldDateLabel(recent.at) : "No exchanges recorded",
        mark: party.due.length ? { label: "Review due", tone: "warning" } : undefined }),
      readout([{ term: "Contacts", description: party.contacts.join(" · ") || "None on file" },
        { term: "NetWatch liaisons", description: party.leads.join(" · ") || "Unassigned" }]),
      compose("div", "party-columns",
        compose("div", "stack", blockHeading("AGREEMENTS", link), ...party.rows.map(agreement)),
        compose("div", "stack", blockHeading("ACTIVITY"), timeline(party.events.map(entry), "No contacts, letters or reports on file."))));
  }

  function render() {
    const { agreements: rows, notice } = getData();
    add.hidden = !getAccess().can("affairs.manage");
    const parties = relationships(rows, paperwork.records()).sort((a, b) => compareText(a.name, b.name));
    const matches = textMatcher(search.value);
    const shown = parties.filter((p) => matches([p.name, ...p.contacts, ...p.leads, ...p.rows.flatMap((r) => [r.title, agreementCode(r.id)])]));
    const groups = Map.groupBy(shown, (p) => p.due.length ? "Review due" : !p.active.length ? "Ended" : p.active.some((r) => !r.lead) ? "Needs liaison" : "Assigned");
    countStrip([["Parties", parties.length], ["Review due", parties.filter((p) => p.due.length).length],
      ["Without liaison", parties.filter((p) => p.active.some((row) => !row.lead)).length]], part(rootEl, "stats"));
    picker.drawList(part(rootEl, "list"), {
      groups: ["Review due", "Needs liaison", "Assigned", "Ended"].filter((label) => groups.has(label)).map((label) => ({ label, rows: groups.get(label) })),
      entry: (p) => codedPick({ title: p.name, detail: p.contacts.join(" · ") || p.leads.join(" · ") || "No contact", code: plural(p.rows.length, "agreement"), tone: p.due.length ? "warning" : undefined }),
      emptyText: notice || (parties.length ? "No matching parties." : "File an agreement to start a relationship record.")
    });
  }

  search.addEventListener("input", render);
  paperwork.listen(() => { if (!rootEl.hidden) render(); });
  return { render, reset() { search.value = ""; picker.select(null); render(); } };
}
