import { codedTitle, plural, recordCode, toOptions } from "../../rules/format.js";
import { agreementTitle } from "../../rules/agreements.js";
import { groupCode } from "../../rules/groups.js";
import { CASE_STATUS } from "../../rules/cases.js";
import { aliasesOf } from "../../rules/intel.js";
import { createSectionSwitcher } from "../../ui/navigation.js";
import { compose, element, fillDatalist, keyList, part, sectionsOf, tag } from "../../ui/dom.js";
import { rowsIf, writer } from "../../db.js";
import { ARREST, NOTE_KINDS, createChargeBook, createCodeBook, createStatusRegistry, prepareTargets } from "../../rules/watchtower.js";
import { createCodex, loadCodex } from "../../rules/codex.js";
import { createTraceRecorder } from "./recorder.js";
import { traceOptions } from "./case-file.js";
import { createWatchtowerDatabase } from "./database.js";
import { groupTag } from "./groups.js";
import { createCyberintel } from "./cyberintel.js";
import { createCases } from "../../ui/cases.js";
import { createWellhouse } from "../wellhouse/index.js";
import { createWarren } from "../warren/index.js";

const SECTIONS = [
  { id: "recorder", icon: "recorder", label: "TRACE RECORDER", capability: "watchtower.record", starts: [["Record trace", "watchtower.record"]] },
  { id: "database", icon: "database", label: "TRACE DATABASE", capability: "watchtower.view" },
  { id: "groups", icon: "groups", label: "CYBERINTELLIGENCE", capability: "watchtower.view" },
  { id: "cases", icon: "documents", label: "CASES", capability: "watchtower.refer", starts: [["Refer report", "watchtower.refer", "refer"], ["Open case", "watchtower.investigate", "add"]] }
];
const STATUS_COLUMNS = "code, tone, description, notice, is_default, requires_agreement, sort_order, retired_at";
const CHARGE_COLUMNS = "code, label, tone, description, method, value_key, value_min, value_max, reason_required, sort_order, retired_at";

export function createWatchtowerNode({ paperwork, viewEl, subNavEl, subnodeNavEl, subnodes, dialog, files, readRows, rpc, getAccess, can, sees, clearance, text, open, ensure, lists, images, history, personnel, openCase: revealCase, openTarget, openGroup }) {
  const sections = sectionsOf(viewEl);
  const suggestionLists = {
    name: part(viewEl, "name-suggestions"),
    affiliation: part(viewEl, "affiliation-suggestions")
  };
  const groupSuggestions = part(viewEl, "group-suggestions");
  const listeners = new Set();
  const extensions = { target: [], group: [], case: [], trace: [] };
  let loadId = 0;
  let statuses = createStatusRegistry();
  let codes = createCodeBook();
  let charges = createChargeBook();
  let codex = createCodex();
  let inner;
  const getStatuses = () => statuses;
  const getCodes = () => codes;
  const getCharges = () => charges;
  const getCodex = () => codex;
  const extras = (kind, part) => (item) => extensions[kind].flatMap((extension) => extension[part]?.(item) ?? []);
  let protective = [];
  const agreements = () => protective;
  const renderStatusKey = (list) => keyList(list, statuses.active.map((status) => ({ term: tag({ label: status.code, tone: status.tone, ...(lists.can("statuses") && { onClick: () => void lists.edit("statuses", status.code), ariaLabel: `Edit ${status.code}` }) }), description: status.description })));

  const renderChargeKey = (list, rows = charges.forMethod(), more = () => null) => keyList(list, rows.map((charge) => ({
    term: tag({ label: charge.label, tone: charge.tone, ...(lists.can("charges") && { onClick: () => void lists.edit("charges", charge.code), ariaLabel: `Edit ${charge.label}` }) }),
    description: compose("span", "", charge.description ?? "", element("small", "", [charge.field?.rangeLabel && charge.field.label, charge.reason_required ? "Reason required" : "Reason optional", more(charge)].filter(Boolean).join(" · ")))
  })));

  const section = () => hosted[switcher.active] ? switcher.active : "main";

  async function loadIntel() {
    const id = ++loadId;
    const [[chargeRows, statusRows, codeRows, rows, groups, nextCodex, caseData]] = await Promise.all([Promise.all([
      ...[["bridewell_charges", CHARGE_COLUMNS], ["watchtower_statuses", STATUS_COLUMNS], ["watchtower_codes", "category, code, label, tone, sort_order, retired_at"]]
        .map(([name, columns]) => rowsIf(can("watchtower.view") || can("watchtower.record"), () => readRows(name, columns))),
      ...["watchtower_targets", "watchtower_groups"].map((name) => rowsIf(can("watchtower.view"), () => rpc(name))),
      loadCodex(rpc, can("codex.view")),
      sees("watchtower.refer") ? rpc("watchtower_cases") : null
    ]), images.load().catch(console.error), ...Object.values(extensions).flat().map((extension) => extension.load?.().catch(console.error))]);
    if (id !== loadId) return;
    codes = createCodeBook(codeRows);
    charges = createChargeBook(chargeRows);
    codex = nextCodex;
    statuses = createStatusRegistry(statusRows);
    const targets = prepareTargets(rows, codes);
    intel.setData(groups, targets);
    fillDatalist(groupSuggestions, intel.names());
    database.setData(targets, { affiliation: intel.names() });
    protective = toOptions(caseData?.agreements ?? [], agreementTitle);
    const caseLoad = cases.setData(caseData);
    intel.refresh();
    wellhouse.refresh();
    recorder.refresh();
    for (const listener of listeners) listener();
    files.refresh();
    await caseLoad;
  }

  const load = () => Promise.all([loadIntel(), hosted[section()]?.load()]);
  const write = (name, ...args) => writer(rpc, () => can("forms.use") && ["reclassify", "watchtower_merge_targets", "watchtower_case_status", "watchtower_case_save", "watchtower_case_remove"].includes(name)
    ? Promise.all([load(), paperwork.load()]) : load())(name, ...args);

  function openCase(id, page) {
    const from = page ? { label: page, open: () => open("watchtower", "groups") } : files.bookmark();
    cases.reveal(id, from);
    open("watchtower", "cases");
    scrollTo({ top: 0, behavior: "instant" });
    cases.focus();
  }

  const updateTargets = (changes) => write("watchtower_update_runner", changes.map(([row, values]) => ({
    p_trace_id: row.id,
    p_name: values.name,
    p_affiliation: values.affiliation,
    p_status: values.status,
    p_role: values.role,
    ...(values.reason && { p_reason: values.reason }),
    ...(statuses.get(values.status)?.requires_agreement && { p_agreement: values.agreement ? Number(values.agreement) : null }),
    ...(values.traces === undefined || Number(values.traces) === row.traces ? {} : { p_traces: Number(values.traces) })
  })));
  const updateTarget = (row, values) => updateTargets([[row, values]]);

  const addTargetNote = (row, kind, text, details, restricted = false) => write("watchtower_add_note", { p_trace_id: row.id, p_text: text, p_kind: kind, p_details: details, p_restricted: restricted });

  async function submitTraceBatch(entries) {
    if (!can("watchtower.record")) throw new Error("Your rank cannot record traces.");
    let results = [];
    const notice = await write("watchtower_record_traces", { p_entries: entries }, (rows) => { results = rows ?? []; });
    return { results, notice: notice ?? "The trace database is up to date." };
  }

  const database = createWatchtowerDatabase({
    rootEl: sections.database,
    suggestionLists, text,
    getStatuses,
    getCodes,
    getCharges,
    can,
    personnel,
    extraBlocks: (row) => [
      ...extras("target", "blocks")(row),
      ...(row.traceNotes.length && sees("watchtower.note") ? [{ type: "content", content: paperwork.contextBar("trace", row.id, row.name, { traces: traceOptions(row) }) }] : [])
    ],
    agreements,
    findGroup: (affiliation) => intel.groupFor(affiliation),
    onOpenGroup: (group) => intel.openGroup(group),
    onOpenTarget: (record) => intel.openPerson(record),
    onChanged() { intel.refresh(); files.refresh(); },
    onAddNote: addTargetNote,
    onUpdateTarget: updateTarget,
    onMergeTargets: (row, duplicate) => write("watchtower_merge_targets", { p_keep_id: row.id, p_merge_id: duplicate.id }),
    onRefer: (row, values) => write("watchtower_case_refer", { p_target: row.id, p_trace_at: values.trace || null, p_grounds: values.grounds, p_text: values.text }),
    images
  });
  const intel = createCyberintel({
    images,
    rootEl: sections.groups,
    dialog,
    files,
    can,
    clearance,
    text,
    getAccess,
    getStatuses,
    getCodes,
    findTarget: database.findByName,
    findTargetById: database.findById,
    fileContext: database.fileContext,
    wantedOf: database.wantedOf,
    updateTargets,
    addTargetNote: (row, ...entry) => addTargetNote(row, NOTE_KINDS.NOTE, ...entry),
    write,
    getCases: () => cases.all(),
    openCase,
    personnel,
    groupBlocks: extras("group", "blocks"),
    targetActions: extras("target", "actions"),
    recordTrace
  });
  const cases = createCases({
    paperwork,
    rootEl: sections.cases,
    dialog,
    images,
    can,
    sees,
    clearance,
    text,
    getAccess,
    findTargetById: database.findById,
    findGroupById: intel.byId,
    openTarget: intel.openPerson,
    openGroup: intel.openGroup,
    related: extras("case", "tabs"),
    personnel,
    write
  });
  function recordTrace(record) {
    open("watchtower", "recorder");
    recorder.start(record.name);
  }
  const followUp = (results) => {
    const arrests = results.filter((result) => result.sanction === ARREST).length;
    return {
      lines: arrests && can("bridewell.view") ? [`${plural(arrests, "arrest")} recorded. File an arrest report as well if lethal force was used, someone was hurt or a case depends on it.`] : [],
      actions: extras("trace", "actions")(results)
    };
  };
  const recorder = createTraceRecorder({ rootEl: sections.recorder, intro: "watchtower.recorder", submitLabel: "Submit traces", followUp, text, images, getCodes, getCharges, renderStatusKey, renderChargeKey, findRecord: database.findByName, recentTraces: database.traces, linkOf: (record) => can("watchtower.file") ? { onOpen: () => intel.openPerson(record), openLabel: `Open target file for ${record.name}` } : {}, getStatuses, getCodex, canLookup: () => can("watchtower.view"), canReview: () => can("watchtower.file"), onSubmitTraceBatch: submitTraceBatch });
  const wellhouse = createWellhouse({ rootEl: sections.wellhouse, navEl: subnodeNavEl, dialog, rpc, getAccess, can, sees, clearance, text, getCodes, getCodex, getCases: () => cases.all(), openCase, write, open, personnel });
  const warren = createWarren({
    rootEl: sections.warren, navEl: subnodeNavEl, dialog, files, personnel, rpc, getAccess, can, text, images, history, open, openCase: revealCase, openTarget, openGroup,
    recordOf: (agent) => ensure("watchtower", "main").then(() => database.findByAgent(agent))
  });
  const hosted = { wellhouse, warren };
  const switcher = createSectionSwitcher({
    sections,
    items: [...SECTIONS, ...subnodes],
    can: (capability) => (capability === "watchtower.record" ? can : sees)(capability), clearance,
    getCount: (id) => id === "cases" && can("watchtower.investigate") ? cases.awaiting() : undefined,
    onShow: (id) => {
      warren.hide();
      if (hosted[id]) return hosted[id].show(inner);
      subnodeNavEl.replaceChildren();
      ({ cases: showCases, groups: intel.render, recorder: recorder.ensureRows })[id]?.();
    }
  });
  const refreshCases = () => { if (sections.cases.checkVisibility()) cases.render(); };
  function showCases() {
    cases.render();
    for (const extension of extensions.case) void Promise.resolve(extension.prepare?.()).catch(console.error);
  }
  const show = (id, page) => {
    inner = page;
    switcher.show(subNavEl, id);
  };

  const assignments = (id) => sees("watchtower.refer") ? [{
    heading: "OPEN CASES",
    notes: cases.all().filter((item) => item.status !== CASE_STATUS.CLOSED && (item.lead === id || item.agents.some((member) => member.user_id === id))).map((item) => ({ title: codedTitle(item), meta: [item.lead === id ? "Case lead" : "Case team", item.statusOf.label].join(" · "), tone: item.statusOf.tone, onOpen: () => openCase(item.id), openLabel: `Open ${item.code}` }))
  }] : [];

  return {
    assignments,
    get section() { return section(); },
    load: (id) => ({ wellhouse: () => Promise.all([ensure("watchtower", "main"), wellhouse.load()]), warren: warren.load })[id]?.() ?? loadIntel(),
    reset() {
      loadId += 1;
      statuses = createStatusRegistry();
      codes = createCodeBook();
      charges = createChargeBook();
      codex = createCodex();
      database.setData([], {}, true);
      intel.reset();
      groupSuggestions.replaceChildren();
      protective = [];
      cases.reset();
      recorder.clear();
      wellhouse.reset();
      warren.reset();
      switcher.reset();
    },
    pending: switcher.pending,
    pages: switcher.pages,
    path: () => [switcher.active, ...hosted[switcher.active]?.path() ?? []],
    finds: [
      { label: "Targets", capability: "watchtower.file", section: "main", list: () => database.all().map((row) => ({ title: row.name, code: recordCode("TGT", row.id), detail: [row.affiliation, row.status].filter(Boolean).join(" · "), tone: row.wanted ? "danger" : statuses.toneOf(row.status), words: aliasesOf(row), open: () => intel.openPerson(row) })) },
      { label: "Organizations", capability: "watchtower.view", section: "main", list: () => intel.all().map((group) => ({ title: group.name, code: groupCode(group.id), detail: codes.label("kind", group.kind), words: group.aliases, open: () => intel.openGroup(group) })) },
      { label: "Cases", capability: "watchtower.refer", section: "main", list: () => cases.all().map((item) => ({ title: item.title, code: item.code, detail: [item.statusOf.label, item.lead_name].filter(Boolean).join(" · "), tone: item.statusOf.tone, words: item.subjects.map(({ name }) => name), open: () => openCase(item.id) })) },
      ...wellhouse.finds
    ],
    subnodes: hosted,
    show,
    hide: () => { warren.hide(); subnodeNavEl.replaceChildren(); },
    intel: {
      getStatuses,
      getCodes,
      getCharges,
      renderStatusKey,
      renderChargeKey,
      recordTrace,
      groupTag,
      findTarget: database.findByName,
      findTargetById: database.findById,
      openTarget: intel.openPerson,
      groupLink: database.groupLink,
      wantedOf: database.wantedOf,
      groups: () => intel.all(),
      groupFor: (name) => intel.groupFor(name),
      groupById: (id) => intel.byId(id),
      cases: () => cases.all(),
      openCase,
      openGroup: intel.openGroup,
      refreshCases,
      extend: (kind, extension) => extensions[kind].push(extension),
      onChange: (listener) => listeners.add(listener)
    }
  };
}
