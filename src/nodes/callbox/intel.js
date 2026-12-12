import { actionBar, cell, element, fillDatalist, kickerOf, marking, part, pick, portrait, readout, sheetHead, tag, tagList, writeTo } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { editTabs, notesList } from "../../ui/dialog.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, noneShown, plural, textMatcher } from "../../rules/format.js";
import { emblemOf } from "../../rules/groups.js";
import { caseCode } from "../../rules/cases.js";
import { NOT_ASSESSED } from "../watchtower/groups.js";

const LOADING = "Loading shared intel…";
const KINDS = [{ value: "target", label: "Target files", code: "TARGET FILE" }, { value: "group", label: "Gang files", code: "GANG FILE" }];
const BULLETIN = { value: "case", label: "Joint bulletins", code: "JOINT BULLETIN" };
const LISTED = [BULLETIN, ...KINDS];
const kindOf = (file) => LISTED.find(({ value }) => value === file.kind);
const keyOf = (file) => `${file.kind}-${file.id}`;

export function createSharedIntel({ rootEl, dialog, can, clearance, text, readersField, write }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const lists = { target: part(rootEl, "target-files"), group: part(rootEl, "group-files") };
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf, onPick: renderFile });
  let shares = [];
  let notice = LOADING;

  const block = (heading, body) => body ? [element("h4", "block-heading", heading), element("p", "note-text", body)] : [];
  const codeTag = (file) => {
    const spec = clearance(file.required_capability);
    return marking(spec, spec.code);
  };
  const statusTag = (file) => ({ target: () => tag({ label: file.status, tone: file.status_tone }), group: () => tag(file.threat ?? NOT_ASSESSED), case: () => tag(file.status) })[file.kind]();

  const shareFields = (file) => [
    ...(file ? [] : [
      { name: "kind", label: "File type", type: "select", options: KINDS },
      { name: "name", label: "File", maxLength: 80, list: lists.target.id, required: true }
    ]),
    readersField(file?.required_capability),
    { name: "note", label: "Note to the NCPD", type: "textarea", rows: 4, maxLength: 1000, value: file?.note ?? "" }
  ];

  const share = (file) => async ({ kind = file.kind, name = file.name, readers: chosen, note }) => {
    let saved;
    return await write("callbox_share", { p_kind: kind, p_name: name, p_readers: chosen, p_note: note }, (id) => {
      saved = id;
      picker.select(keyOf({ kind, id }));
    }) ?? say(`${shares.find((entry) => entry.kind === kind && entry.id === saved)?.name ?? name} shared with the NCPD.`);
  };

  const shareForm = (file) => dialog.form({
    submitLabel: file ? "Save sharing" : "Share file",
    note: file ? "" : text("callbox.intel.manage"),
    fields: shareFields(file),
    onChange: ({ kind }, form) => form.elements.name?.setAttribute("list", lists[kind].id),
    run: share(file)
  });

  function openShare(file) {
    dialog.open({
      kicker,
      title: file.name,
      blocks: [editTabs("share", "Sharing", shareForm(file), dialog.form({ submitLabel: "Withdraw file", note: "Withdraw this file from the Callbox? The Watchtower record does not change.", fields: [], run: () => write("callbox_unshare", { p_id: file.id }) }), "Withdraw")]
    });
  }

  const targetFacts = (file) => [
    { term: "Affiliation", description: file.affiliation || "None" },
    { term: "Role", description: file.role ?? "—" },
    { term: "Status", description: statusTag(file) },
    { term: "Times traced", description: formatCount(file.traces) },
    { term: "Last traced", description: file.last_traced ? getWorldDateLabel(file.last_traced) : "—" }
  ];

  const groupFacts = (file) => [
    { term: "Type", description: file.group_kind ?? "—" },
    { term: "Also known as", description: file.aliases.join(", ") || "—" },
    { term: "Turf", description: file.turf || "—" },
    { term: "Street threat", description: statusTag(file) },
    { term: "Net threat", description: tag(file.net_threat ?? NOT_ASSESSED) }
  ];

  const advisory = (file) => file.status_description ? [element("h4", "block-heading", "NETWATCH ADVISORY"), notesList([{ title: file.status, text: file.status_description, tone: file.status_tone }], "")] : [];
  const subjectEntry = (subject) => ({
    title: `${subject.name} · ${subject.involvement.label}`,
    tone: subject.status_tone ?? subject.threat?.tone ?? subject.involvement.tone,
    text: subject.status_description ?? (subject.kind === "group" ? `Street threat: ${(subject.threat ?? NOT_ASSESSED).label}` : "No Watchtower file."),
    meta: [subject.status, subject.affiliation].filter(Boolean).join(" · ")
  });

  function renderBulletin(file) {
    detailEl.replaceChildren(
      sheetHead(`${caseCode(file.id)} // ${BULLETIN.code}`, file.name, tagList([file.status])),
      readout([
        { term: "Status", description: statusTag(file) },
        { term: "Distribution", description: marking(clearance(file.required_capability)) },
        { term: "Released by", description: agentLabel(file.released_by_name) },
        { term: "Released", description: getWorldDateLabel(file.released_at) },
        ...(file.closed_at ? [{ term: "Closed", description: getWorldDateLabel(file.closed_at) }] : [])
      ]),
      ...block("NETWATCH NOTE", file.note),
      element("h4", "block-heading", "SUBJECTS"),
      notesList(file.subjects.map(subjectEntry), "No subjects released."),
      element("h4", "block-heading", "DEVELOPMENTS"),
      notesList(file.entries.map((entry) => ({ title: entry.kind.label, tone: entry.kind.tone, addedAt: entry.addedAt, text: entry.text })), "No developments released.")
    );
  }

  function renderFile(file) {
    detailEl.hidden = !file;
    if (!file) return;
    if (file.kind === BULLETIN.value) return renderBulletin(file);
    detailEl.replaceChildren(
      sheetHead(kindOf(file).code, file.name),
      ...(file.kind === "group" ? portrait(emblemOf([file.name, ...file.aliases]).emblem) : []),
      readout([
        ...(file.kind === "target" ? targetFacts(file) : groupFacts(file)),
        { term: "Distribution", description: marking(clearance(file.required_capability)) },
        { term: "Shared by", description: agentLabel(file.shared_by_name) },
        { term: "Shared", description: getWorldDateLabel(file.updated_at) }
      ]),
      ...block("OVERVIEW", file.overview),
      ...advisory(file),
      ...block("NETWATCH NOTE", file.note),
      ...(can("callbox.manage") ? actionBar([["Edit sharing", () => openShare(file)]]) : [])
    );
  }

  function render() {
    const matches = textMatcher(searchEl.value);
    const shown = shares.filter((file) => matches([file.name, file.affiliation, file.role, file.status?.label ?? file.status, file.group_kind, file.turf, file.note, ...(file.aliases ?? []), ...(file.subjects ?? []).map(({ name }) => name)]));
    picker.drawTable(listEl, {
      head: ["File", "Status", "Distribution"],
      groups: LISTED.map(({ value, label }) => ({ label, rows: shown.filter((file) => file.kind === value) })).filter(({ rows }) => rows.length),
      entry: (file) => pick(file.name, { target: () => file.affiliation || "No affiliation", group: () => file.group_kind ?? "", case: () => `${caseCode(file.id)} · ${plural(file.subjects.length, "subject")}` }[file.kind]()),
      cells: (file) => [cell(statusTag(file), "ledger-fit"), cell(codeTag(file), "ledger-fit")],
      emptyText: noneShown("shared files", shares.length, notice)
    });
  }

  addEl.addEventListener("click", () => dialog.open({ kicker, title: "Share file", blocks: [shareForm()] }));
  searchEl.addEventListener("input", render);

  return {
    render,
    setData(rows, files, briefs) {
      shares = [...briefs.map((brief) => ({ ...brief, kind: BULLETIN.value, name: brief.title })), ...rows];
      notice = "";
      addEl.hidden = !files.length;
      for (const kind of KINDS) fillDatalist(lists[kind.value], files.filter((file) => file.kind === kind.value).map((file) => file.name));
      render();
    },
    reset() {
      shares = [];
      notice = LOADING;
      searchEl.value = "";
      addEl.hidden = true;
      say("");
      render();
    }
  };
}
