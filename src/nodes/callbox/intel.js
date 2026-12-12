import { actionBar, cell, compose, element, fillDatalist, kickerOf, marking, part, pick, portrait, readout, sheetHead, tag, writeTo } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { editTabs } from "../../ui/dialog.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, formatCount, noneShown, textMatcher } from "../../rules/format.js";
import { emblemOf } from "../../rules/groups.js";
import { NOT_ASSESSED } from "../watchtower/groups.js";

const LOADING = "Loading shared intel…";
const KINDS = [{ value: "target", label: "Target files", code: "TARGET FILE" }, { value: "group", label: "Gang files", code: "GANG FILE" }];
const kindOf = (file) => KINDS.find(({ value }) => value === file.kind);

export function createSharedIntel({ rootEl, dialog, can, clearance, text, readersField, write }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const lists = { target: part(rootEl, "target-files"), group: part(rootEl, "group-files") };
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (file) => file.id, onPick: renderFile });
  let shares = [];
  let notice = LOADING;

  const block = (heading, body) => body ? [element("h4", "block-heading", heading), element("p", "note-text", body)] : [];
  const codeTag = (file) => {
    const spec = clearance(file.required_capability);
    return marking(spec, spec.code);
  };
  const statusTag = (file) => file.kind === "target" ? tag({ label: file.status, tone: file.status_tone }) : tag(file.threat ?? NOT_ASSESSED);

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
      picker.select(id);
    }) ?? say(`${shares.find((entry) => entry.id === saved)?.name ?? name} shared with the NCPD.`);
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
    { term: "Status", description: compose("span", "", statusTag(file), element("small", "", file.status_description ?? "")) },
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

  function renderFile(file) {
    detailEl.hidden = !file;
    if (!file) return;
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
      ...block("NETWATCH NOTE", file.note),
      ...(can("callbox.manage") ? actionBar([["Edit sharing", () => openShare(file)]]) : [])
    );
  }

  function render() {
    const matches = textMatcher(searchEl.value);
    const shown = shares.filter((file) => matches([file.name, file.affiliation, file.role, file.status, file.group_kind, file.turf, file.note, ...(file.aliases ?? [])]));
    picker.drawTable(listEl, {
      head: ["File", "Status", "Distribution"],
      groups: KINDS.map(({ value, label }) => ({ label, rows: shown.filter((file) => file.kind === value) })).filter(({ rows }) => rows.length),
      entry: (file) => pick(file.name, file.kind === "target" ? file.affiliation || "No affiliation" : file.group_kind ?? ""),
      cells: (file) => [cell(statusTag(file), "ledger-fit"), cell(codeTag(file), "ledger-fit")],
      emptyText: noneShown("shared files", shares.length, notice)
    });
  }

  addEl.addEventListener("click", () => dialog.open({ kicker, title: "Share file", blocks: [shareForm()] }));
  searchEl.addEventListener("input", render);

  return {
    render,
    setData(rows, files) {
      shares = rows;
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
