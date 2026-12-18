import { compose, countStrip, element, fillDays, keyList, linkButton, logTimeCell, part, statusCell, cell, writeTo } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { renderNavButtons } from "../../ui/navigation.js";
import { agentLabel, compareText, formatEddies, noneShown, plural, textMatcher, titleCase } from "../../rules/format.js";
import { ACTION_TONES, LOG_VIEWS, categoryName, logChanges, logReason, mergeLog, withCount, withSerial } from "../../rules/armory.js";

export const DATAFORT_READERS = ["personnel.view", "armory.manage", "watchtower.control", "bridewell.control", "collator.manage", "callbox.manage", "budget.manage", "codex.manage", "documents.manage", "announcements.manage", "classifications.manage"];

const MANUAL = "Database (manual edit)";
const TONES = { ...ACTION_TONES, RETIRED: "warning", RESTORED: "case", RECLASSIFIED: "danger", RANK: "case", FLAGS: "case", STATUS: "warning", TRACE: "neutral" };
const EMPTY_VALUES = { RANK: "Unassigned", POST: "None" };
const ALL = { value: "", label: "All", match: () => true };

const actorOf = (entry) => entry.manual ? MANUAL : agentLabel(entry.actor);
const recordCell = (subject, detail) => cell(compose("div", "ledger-name", subject instanceof Node ? subject : element("strong", "", subject), detail && element("small", "", detail)));
const shift = (label, from, to) => ({ term: label, description: compose("span", "", from !== undefined && `${from} → `, element("b", "", to ?? "—")) });
const parseChanges = (text) => (text ? text.split("; ") : []).map((line) => {
  const [, label, from, to] = line.match(/^([^:]+): (.*) → (.*)$/) ?? [null, "Change", undefined, line];
  return shift(label, from, to);
});
const counts = (pairs) => (shown) => pairs.map(([label, action]) => [label, shown.filter((row) => row.action === action).length]);
const valuesOf = (rows, keyOf, labelOf = (value) => value) => [ALL, ...[...new Set(rows.map(keyOf))].sort(compareText).map((value) => ({ value, label: labelOf(value), match: (row) => keyOf(row) === value }))];

export function createDatafort({ rootEl, rpc, can, peer, ensure }) {
  const sourcesEl = part(rootEl, "sources");
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const tableEl = part(rootEl, "list");
  const moreEl = part(rootEl, "more");
  const moreLabel = moreEl.textContent;
  const say = writeTo(part(rootEl, "status"));
  const states = new Map();
  let active;
  let generation = 0;

  const opener = (label, open) => linkButton(label, `Open ${label}`, () => void open().catch((error) => say(error.message)));
  async function openTarget(name) {
    await ensure("watchtower");
    const record = peer("watchtower").intel.findTarget(name);
    if (!record) return say(`No target file is named ${name}.`);
    peer("watchtower").intel.openTarget(record);
  }
  async function openDepot(id) {
    await ensure("depot");
    if (!peer("depot").openEntry(id)) say("That depot record is no longer on file.");
  }

  const SOURCES = [
    {
      id: "changes", label: "Changes", capability: DATAFORT_READERS, at: "at",
      stats: counts([["Added", "ADDED"], ["Edited", "EDITED"], ["Reclassified", "RECLASSIFIED"], ["Retired", "RETIRED"], ["Removed", "REMOVED"]]),
      views: (rows) => valuesOf(rows, (row) => row.area),
      row: (entry) => ({ at: entry.at, action: entry.action, area: entry.area, record: recordCell(entry.subject, entry.area), changes: parseChanges(entry.changes), reason: entry.reason, actor: actorOf(entry), search: [entry.subject, entry.area, entry.changes, entry.reason] })
    },
    {
      id: "access", label: "Access", capability: "personnel.view", at: "at",
      stats: counts([["Rank", "RANK"], ["Flags", "FLAGS"], ["Post", "POST"], ["Status", "STATUS"]]),
      views: (rows) => valuesOf(rows, (row) => row.action, titleCase),
      row: (entry) => {
        const empty = EMPTY_VALUES[entry.action] ?? "—";
        return { at: entry.at, action: entry.action, record: recordCell(entry.subject), changes: [shift(titleCase(entry.action), entry.from || empty, entry.to || empty)], reason: entry.reason, actor: actorOf(entry), search: [entry.subject, entry.from, entry.to, entry.reason] };
      }
    },
    {
      id: "traces", label: "Traces", capability: "watchtower.control", at: "at",
      stats: (shown) => [["Sanctions", shown.filter((row) => row.sanctioned).length]],
      views: () => [ALL, { value: "sanctioned", label: "With a sanction", match: (row) => row.sanctioned }, { value: "plain", label: "Without a sanction", match: (row) => !row.sanctioned }],
      row: (entry) => {
        const charge = entry.sanction_label ?? (entry.sanction && titleCase(entry.sanction));
        const sanction = charge && [charge, entry.amount && formatEddies(entry.amount), entry.minutes && plural(entry.minutes, "minute")].filter(Boolean).join(" · ");
        return {
          at: entry.at, action: charge ? charge.toUpperCase() : "TRACE", tone: charge ? "warning" : "neutral", sanctioned: Boolean(charge),
          record: recordCell(opener(entry.subject, () => openTarget(entry.subject)), entry.affiliation),
          changes: [entry.status && shift("Status", undefined, entry.status), sanction && shift("Sanction", undefined, sanction), entry.method && shift("Route", undefined, [entry.method, entry.relay && `via ${entry.relay}`].filter(Boolean).join(" "))].filter(Boolean),
          reason: entry.note, actor: agentLabel(entry.actor), search: [entry.subject, entry.affiliation, entry.status, sanction, entry.note, entry.relay]
        };
      }
    },
    {
      id: "depot", label: "Depot", capability: "armory.manage", at: "created_at", merge: mergeLog,
      stats: counts([["Added", "ADDED"], ["Issued", "ISSUED"], ["Returned", "RETURNED"], ["Removed", "REMOVED"]]),
      views: () => LOG_VIEWS.map((view) => ({ value: view === LOG_VIEWS[0] ? "" : view.value, label: view.label, match: (row) => view.match(row.raw) })),
      row: (entry) => ({
        at: entry.created_at, action: entry.action, raw: entry,
        record: recordCell(opener(withCount(entry.item_name, entry.units), () => openDepot(entry.item_id)), withSerial(categoryName(entry.item_category), entry.serials.join(", "))),
        changes: logChanges(entry).map(({ label, from, to }) => shift(label, from, to)),
        reason: logReason(entry), actor: agentLabel(entry.actor_name),
        search: [entry.item_name, entry.item_serial, categoryName(entry.item_category), entry.from_name, entry.to_name, entry.reason, entry.changes, entry.purchase_id]
      })
    }
  ];

  const stateOf = (source) => states.get(source.id) ?? states.set(source.id, { raw: [], rows: [], more: false, loaded: false, notice: "" }).get(source.id);
  const draw = (rows) => rows.map((row) => compose("tr", "", logTimeCell(row.at, row.tone ?? TONES[row.action]), statusCell(row.action, row.tone ?? TONES[row.action]), row.record, cell(keyList(element("dl", "change-list"), row.changes)), cell(row.reason ?? ""), cell(row.actor, "ledger-fit")));

  async function fetchPage(source, older = false) {
    const state = stateOf(source);
    if (state.loading) return;
    const id = generation;
    state.loading = true;
    state.notice = "Loading the log…";
    state.failed = false;
    try {
      const page = await rpc("datafort_log", { p_source: source.id, p_before: older ? state.raw.at(-1)?.[source.at] ?? null : null });
      if (id !== generation) return;
      const raw = older ? [...state.raw, ...page.rows] : page.rows;
      const rows = source.merge ? source.merge(raw).map(source.row) : [...(older ? state.rows : []), ...page.rows.map(source.row)];
      Object.assign(state, { raw, rows, more: page.more, notice: "" });
    } catch (error) {
      if (id !== generation) return;
      state.notice = `Could not load this log. ${error.message}`;
      state.failed = true;
    }
    Object.assign(state, { loading: false, loaded: true });
    if (!rootEl.hidden && active === source) render();
  }

  function render() {
    const available = SOURCES.filter((source) => [source.capability].flat().some(can));
    active = available.find((source) => source === active) ?? available[0];
    renderNavButtons(sourcesEl, available, { activeId: active?.id, onSelect: (id) => { active = available.find((source) => source.id === id); viewEl.value = ""; render(); } });
    if (!active) return;
    const state = stateOf(active);
    if (!state.loaded && !state.loading) void fetchPage(active);
    const views = active.views(state.rows);
    setOptions(viewEl, views);
    const view = views.find((option) => option.value === viewEl.value) ?? ALL;
    const matches = textMatcher(searchEl.value);
    const shown = state.rows.filter((row) => view.match(row) && matches([...row.search, row.action, row.actor]));
    countStrip([["Entries", shown.length], ...active.stats(shown)], part(rootEl, "stats"));
    fillDays(tableEl, shown, draw, noneShown("entries", state.rows.length, state.notice), ["entry", "entries"], (row) => row.at);
    say(state.failed && shown.length ? state.notice : "");
    moreEl.disabled = state.loading;
    moreEl.hidden = !state.more && !state.failed;
    moreEl.textContent = state.failed ? "Retry" : moreLabel;
  }

  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  moreEl.addEventListener("click", () => {
    if (!active) return;
    void fetchPage(active, stateOf(active).more);
    moreEl.disabled = true;
  });

  return {
    render,
    reload() {
      generation += 1;
      states.clear();
      if (!rootEl.hidden) render();
    },
    reset() {
      generation += 1;
      states.clear();
      active = undefined;
      searchEl.value = "";
      say("");
      sourcesEl.replaceChildren();
      tableEl.replaceChildren(tableEl.tHead);
      moreEl.hidden = true;
    }
  };
}
