import { actionBar, blockHeading, card, codedPick, compose, countStrip, element, listOr, part, sheetHead, tag, tagList, toned, writeTo } from "../../ui/dom.js";
import { markTag } from "../../ui/classification.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { historyBlock, notesList, timeline } from "../../ui/dialog.js";
import { documentBlock, documentSheet, prose } from "../../ui/markdown.js";
import { transferredEntry, transferredSheet } from "../../ui/transferred.js";
import { setOptions } from "../../ui/fields.js";
import { getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { formatCount, groupByChoice, noneShown } from "../../rules/format.js";
import { disciplineLabels } from "../../rules/watchtower.js";
import { GENERAL, MESSAGE, SYNTHESIS, VIEWS, movedFilter, prepareEntry, recordFilter, scopesFor } from "../../rules/warren.js";

const LOADING = "Loading…";
const LINK_LABELS = { target: "Target file", group: "Organization", case: "Case", evidence: "Evidence", breach: "Blackwall breach" };

export function createRecordSection({ rootEl, kind, rpc, can, text, history, getAccess, program, forms, discussion, noteOf, assignments, openLink, openCase, visits }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (row) => row.id, nameOf: (row) => row.code, onPick: open });
  let shown;
  const follow = (link) => void openLink(link).catch((error) => say(error.message));
  const kindOf = () => program().kinds.get(kind);
  const label = (category, code) => program().codes.of(category, code).label;

  const marked = (name) => compose("span", "", name, " ", tag({ label: "Restricted", tone: "warning" }));

  function valueOf(field, value) {
    if (field.kind === "code") return label(field.category, value);
    return field.kind === "date" ? getWorldDateLabel(value) : value;
  }

  function facts(record) {
    const { spec } = kindOf();
    const shared = record.shared.map((id) => program().programs.get(id)?.name).filter(Boolean);
    return [
      { term: "Filed for", description: program().byId.get(record.id)?.filed },
      { term: "Shared with", description: shared.join(", ") },
      { term: spec.lead, description: record.lead_name ?? "Unassigned" },
      { term: spec.team, description: record.team.map((member) => member.agent_name).join(", ") || "—" },
      ...(spec.objectives ? [{ term: "Objectives", description: compose("span", "", ...record.objectives.map((code) => element("small", "", label("objective", code)))) }] : []),
      ...spec.fields.filter((field) => field.kind !== "long" && !field.protected && record.details[field.name]).map((field) => ({ term: field.label, description: valueOf(field, record.details[field.name]) })),
      { term: "Filed by", description: compose("span", "", record.created_by ?? "On file", element("small", "", getWorldDateLabel(record.created_at))) },
      { term: "Last activity", description: getWorldDateTimeLabel(program().byId.get(record.id)?.active_at ?? record.updated_at) }
    ].filter(({ description }) => description && description.textContent !== "");
  }

  function linkCard(record, link) {
    const name = link.kind === "record" ? program().kinds.get(link.of)?.noun ?? "Record" : LINK_LABELS[link.kind];
    if (!link.label) return element("p", "form-note", `${LINK_LABELS[link.kind] ?? "Record"} linked. You do not have access to open it.`);
    return card({ label: name, title: link.label, description: [link.protected && "Restricted", link.detail, link.note].filter(Boolean).join(" · "), action: "Open", onClick: () => follow(link) });
  }

  function findings(entries) {
    const groups = kindOf().spec.entries.filter((entry) => entry.certainty).map(({ code }) => [code, entries.filter((entry) => entry.kind === code)]).filter(([, rows]) => rows.length);
    return groups.flatMap(([code, rows]) => [blockHeading(`${label("entry", code)} (${formatCount(rows.length)})`), notesList(rows.map((entry) => ({ ...noteOf(entry), title: entry.certainty.label })))]);
  }

  function passages(record) {
    return kindOf().spec.fields.filter((field) => (field.kind === "long" || field.protected) && record.details[field.name])
      .flatMap((field) => [blockHeading(field.protected ? marked(field.label) : field.label), prose(record.details[field.name], "brief")]);
  }

  function draw(record, log) {
    const { spec, noun } = kindOf();
    const entries = record.entries.map((entry) => prepareEntry(entry, program().codes));
    const written = entries.filter((entry) => entry.kind !== MESSAGE);
    const certain = new Set(spec.entries.filter((entry) => entry.certainty).map(({ code }) => code));
    const logged = written.filter((entry) => !certain.has(entry.kind));
    const messages = entries.filter((entry) => entry.kind === MESSAGE);
    const statusOf = program().codes.of(`${kind}_status`, record.status);
    const kinds = spec.entries.length > 1;
    const writes = record.can_write;
    detailEl.replaceChildren(
      sheetHead(`${record.code} // ${label(`${kind}_type`, record.type)}`, record.title, compose("div", "tag-list", tag(statusOf), record.compartment && markTag(record.classification))),
      ...actionBar(forms.actions(record)),
      ...(record.attention ? [toned(compose("div", "callout", element("span", "data-label", "Waiting for program leadership"), element("p", "", record.attention)), "warning")] : []),
      ...(record.disciplines.length ? [tagList(disciplineLabels(program().codes, record.disciplines).map((name) => ({ label: name })))] : []),
      documentSheet({
        key: `warren-${kind}`,
        label: `${noun} FILE`.toUpperCase(),
        facts: facts(record),
        more: [
          blockHeading("ASSIGNMENTS"),
          ...assignments.draw(record.tasks, { owner: record, title: record.code, say, canTick: writes, canEdit: writes, canAdd: writes, emptyText: "No assignments recorded." }),
          blockHeading(`LINKS (${formatCount(record.links.length)})`, writes && ["Link", () => void forms.openLinks(record)]),
          listOr(record.links, (rows) => compose("div", "card-grid", ...rows.map((link) => linkCard(record, link))), "Nothing linked."),
          ...(record.disciplines.includes(SYNTHESIS) && !record.links.some((link) => link.kind === "record") ? [element("p", "form-note", text("warren.synthesis"))] : [])
        ],
        main: [
          documentBlock({ label: spec.body.toUpperCase(), title: `${record.code} ${spec.body.toLowerCase()}`, text: record.body, empty: "No text recorded.", actions: [record.can_edit && [record.body ? "Edit" : "Write", () => forms.openDocument(record)]] }),
          ...passages(record),
          ...(record.withheld ? [element("p", "form-note", text("warren.withheld"))] : []),
          ...findings(entries),
          ...(record.supplied.length ? [blockHeading(`INTELLIGENCE SUPPLIED (${formatCount(record.supplied.length)})`), timeline(record.supplied.toReversed().map((entry) => ({ ...noteOf(prepareEntry(entry, program().codes)), title: entry.on, onOpen: () => follow({ kind: "record", ref: entry.record }), openLabel: `Open ${entry.on}` })))] : []),
          ...(kinds ? [blockHeading(`LOG (${formatCount(logged.length)})`, writes && ["Log entry", () => forms.openEntry(record)]), timeline(logged.toReversed().map(noteOf), "Nothing logged yet.")] : [])
        ],
        side: [
          blockHeading(`DISCUSSION (${formatCount(messages.length)})`),
          ...discussion.draw({ key: record.id, entries: messages.toReversed(), placeholder: `Write to everyone who can open ${record.code}`, emptyText: "No messages recorded.", posts: writes ? [["Post", { record: record.id }]] : [] }),
          log && historyBlock("HISTORY", log.notes.toReversed())
        ]
      })
    );
  }

  async function open(row) {
    detailEl.hidden = !row;
    if (!row) {
      shown = undefined;
      return detailEl.replaceChildren();
    }
    if (row.at) {
      shown = undefined;
      return detailEl.replaceChildren(...transferredSheet(row, openCase));
    }
    if (shown?.id !== row.id) {
      shown = { id: row.id, code: row.code };
      detailEl.replaceChildren(sheetHead(row.code, row.title), element("p", "form-note", "Opening the record…"));
    }
    const target = shown;
    const opened = target.request = Promise.all([rpc("warren_record", { p_id: row.id }), history("warren", row.id)]);
    try {
      const [record, log] = await opened;
      if (target === shown && target.request === opened) draw(record, log);
    } catch (error) {
      if (target === shown && target.request === opened) detailEl.replaceChildren(sheetHead(row.code, row.title), toned(element("p", "form-note", `Could not open this record. ${error.message}`), "danger"));
    }
  }

  const changed = (row) => visits.isNew(row.opened_at, row.opened_by) || program().recent.some((entry) => entry.record === row.id && visits.isNew(entry.addedAt, entry.by));

  const entry = (row) => codedPick({
    title: row.title,
    detail: [changed(row) && "New", program().scoped && row.filed, row.typeOf.label, row.lead_name, disciplineLabels(program().codes, row.disciplines).join(", "), row.attention && "Waiting for leadership", !row.attention && row.quiet && "Quiet for two weeks"].filter(Boolean).join(" · "),
    code: row.code,
    tone: row.attention ? "warning" : row.closed ? "neutral" : row.statusOf.tone
  });

  function render() {
    const { codes, records, moved } = program();
    const spec = kindOf()?.spec;
    const rows = records.filter((record) => record.kind === kind);
    const transferred = moved.filter((row) => row.kind === kind);
    addEl.hidden = !spec || !scopesFor(program(), can, kind).length;
    addEl.textContent = `Add ${kindOf()?.noun ?? "record"}`;
    searchEl.placeholder = "Search title, code, people, or details…";
    setOptions(viewEl, [
      { value: VIEWS.ALL, label: "All" }, { value: VIEWS.MINE, label: "Named to me" },
      ...(program().scoped ? [...program().programs.values()].map(({ id, name }) => ({ value: `program:${id}`, label: name })) : []),
      ...(rows.some((row) => !row.program && !row.borrowed) ? [{ value: "program:", label: `General ${GENERAL}` }] : []),
      ...(rows.some((row) => row.borrowed) ? [{ value: "program:shared", label: "Shared by another program" }] : []),
      ...codes.list(`${kind}_type`, rows.map((row) => row.type)).map(({ value, label: name }) => ({ value: `type:${value}`, label: name })),
      ...(spec?.disciplines ? codes.list("discipline").map(({ value, label: name }) => ({ value: `discipline:${value}`, label: name })) : [])
    ]);
    const visible = rows.filter(recordFilter(viewEl.value, searchEl.value, getAccess().userId));
    const left = transferred.filter(movedFilter(viewEl.value, searchEl.value));
    const statuses = codes.all(`${kind}_status`);
    countStrip([...statuses.map(({ value, label: name }) => [name, rows.filter((row) => row.status === value).length]), ["Transferred", transferred.length]].filter(([, count]) => count), part(rootEl, "stats"));
    picker.drawList(listEl, { groups: [...groupByChoice(statuses, visible), ...(left.length ? [{ label: "Transferred", rows: left }] : [])], entry: (row) => row.at ? transferredEntry(row) : entry(row), emptyText: noneShown(`${kindOf()?.noun ?? "record"}s`, rows.length + transferred.length, kindOf() ? "" : LOADING) });
  }

  keepRecord(rootEl, picker, (id) => {
    searchEl.value = "";
    viewEl.value = VIEWS.ALL;
    say("");
    picker.select(id);
  });

  searchEl.addEventListener("input", render);
  viewEl.addEventListener("change", render);
  addEl.addEventListener("click", () => forms.openRecord(kind));

  return {
    render,
    say,
    reset() {
      shown = undefined;
      searchEl.value = "";
      say("");
      detailEl.replaceChildren();
    }
  };
}
