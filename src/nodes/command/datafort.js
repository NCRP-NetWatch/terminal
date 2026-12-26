import { button, compose, countStrip, element, fillDays, keyList, linkButton, logTimeCell, part, statusCell, cell, writeTo } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { REASON_NOTE } from "../../ui/forms.js";
import { renderViews } from "../../ui/navigation.js";
import { agentLabel, compareText, formatEddies, noneShown, plural, textMatcher, titleCase } from "../../rules/format.js";
import { getWorldDateTimeLabel } from "../../rules/dates.js";
import { authorOf } from "../../ui/history.js";
import { ACTION_TONES, LOG_VIEWS, categoryName, logChanges, logReason, mergeLog, withCount, withSerial } from "../../rules/armory.js";

export const DATAFORT_READERS = ["personnel.view", "armory.manage", "watchtower.control", "bridewell.control", "affairs.manage", "ncpd.manage", "affairs.internal", "affairs.officer", "budget.manage", "codex.manage", "documents.manage", "announcements.manage", "classifications.manage", "command.override"];

const TONES = { ...ACTION_TONES, RETIRED: "warning", RESTORED: "case", REASSIGNED: "case", RECLASSIFIED: "danger", SHARED: "case", ENDED: "warning", CLOSED: "warning", SANCTION: "warning", RANK: "case", FLAGS: "case", POST: "case", NODE: "case", SUBNODE: "case", STATUS: "warning", TRACE: "neutral", SENT: "case", FAILED: "danger", PENDING: "warning", SENDING: "neutral" };
const ALL = { value: "", label: "All", match: () => true };
const PERIODS = [ALL, ...[["Last 24 hours", 1], ["Last 7 days", 7], ["Last 30 days", 30]].map(([label, days]) => ({ value: String(days), label, match: (row) => Date.now() - Date.parse(row.at) <= days * 86400000 }))];

const recordCell = (subject, detail, action) => cell(compose("div", "ledger-name", subject instanceof Node ? subject : element("strong", "", subject), detail && element("small", "", detail), action));
const shift = (label, from, to) => ({ term: label, description: compose("span", "", from !== undefined && `${from} → `, element("b", "", to ?? "—")) });
const parseChanges = (text) => (text ? text.split("; ") : []).map((line) => {
  const [, label, from, to] = line.match(/^([^:]+): (.*) → (.*)$/) ?? [null, "Change", undefined, line];
  return shift(label, from, to);
});
const counts = (pairs) => (shown) => pairs.map(([label, action]) => [label, shown.filter((row) => row.action === action).length]);
const valuesOf = (rows, keyOf, labelOf = (value) => value) => [ALL, ...[...new Set(rows.map(keyOf))].sort(compareText).map((value) => ({ value, label: labelOf(value), match: (row) => keyOf(row) === value }))];

export function createDatafort({ rootEl, rpc, can, sees, peer, ensure, openCase, openTarget, dialog, text, personnel, openers }) {
  const sourcesEl = part(rootEl, "sources");
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const actorEl = part(rootEl, "actor");
  const nodeEl = part(rootEl, "node");
  const periodEl = part(rootEl, "period");
  const toolsEl = part(rootEl, "tools");
  const tableEl = part(rootEl, "list");
  const moreEl = part(rootEl, "more");
  const moreLabel = moreEl.textContent;
  const say = writeTo(part(rootEl, "status"));
  const states = new Map();
  let active;
  let generation = 0;

  const opener = (label, open) => linkButton(label, `Open ${label}`, () => void open().catch((error) => say(error.message)));
  async function openDepot(id) {
    await ensure("depot", "workshop");
    if (!peer("depot").openEntry(id)) say("That depot record is no longer on file.");
  }
  const OPENERS = { agent: (entry) => personnel.open(entry.record), case: (entry) => openCase(entry.record), target: (entry) => openTarget(entry.record), trace: (entry) => openTarget(entry.record), item: (entry) => openDepot(entry.record), ...Object.fromEntries(Object.entries(openers).map(([entity, open]) => [entity, (entry) => open(Number(entry.record))])) };
  const subjectOf = (entry) => OPENERS[entry.entity] && entry.action !== "REMOVED" ? opener(entry.subject, () => OPENERS[entry.entity](entry)) : entry.subject;

  async function act(run, done) {
    try {
      say(done(await run()));
      reload();
    } catch (error) {
      say(error.message);
    }
  }
  function openRoutes(state) {
    dialog.open({
      kicker: "COMMAND // DATAFORT", title: "Discord notifications",
      blocks: [{
        type: "form", submitLabel: "Save", note: text("command.datafort.discord"),
        fields: [{ name: "routes", label: "Post to Discord", type: "checkboxes", value: state.routes.filter((route) => route.notify).map((route) => route.key), options: state.routes.map((route) => ({ value: route.key, label: route.label })) }],
        onSubmit: async ({ routes }) => {
          for (const route of state.routes.filter((entry) => entry.notify !== routes.includes(entry.key))) await rpc("discord_route_set", { p_key: route.key, p_notify: !route.notify });
          dialog.close();
          reload();
        }
      }]
    });
  }
  const openRestore = (entry) => dialog.formIn("COMMAND // DATAFORT")(entry.subject, {
    submitLabel: "Restore record", note: text("records.restore"), fields: [REASON_NOTE],
    run: async ({ reason }) => {
      await rpc("record_restore", { p_entity: entry.entity, p_id: Number(entry.record), p_reason: reason });
      reload();
    }
  });
  const discordTools = (state) => !can("command.override") ? [] : [
    button("Check webhook", () => act(() => rpc("discord_check", {}), () => "Webhook check queued. Its result appears here in a few seconds.")),
    button("Retry failed", () => act(() => rpc("discord_retry", { p_ids: null }), (count) => count ? `${plural(count, "notification")} queued again.` : "Nothing has failed.")),
    button("Settings", () => openRoutes(state))
  ];

  const changeRow = (entry) => ({ at: entry.at, action: entry.action, area: entry.area, node: entry.node, record: recordCell(subjectOf(entry), entry.area, entry.restorable && linkButton("Restore", `Restore ${entry.subject}`, () => openRestore(entry))), changes: parseChanges(entry.changes), reason: entry.reason, actor: authorOf(entry), search: [entry.subject, entry.area, entry.changes, entry.reason] });
  const SOURCES = [
    {
      id: "changes", label: "Changes", capability: DATAFORT_READERS, at: "at",
      stats: counts([["Added", "ADDED"], ["Edited", "EDITED"], ["Reclassified", "RECLASSIFIED"], ["Shared", "SHARED"], ["Retired", "RETIRED"], ["Removed", "REMOVED"]]),
      views: (rows) => valuesOf(rows, (row) => row.area),
      row: changeRow
    },
    {
      id: "access", label: "Personnel", capability: "personnel.view", at: "at",
      stats: counts([["Rank", "RANK"], ["Post", "POST"], ["NODE", "NODE"], ["Status", "STATUS"]]),
      views: (rows) => valuesOf(rows, (row) => row.action, titleCase),
      row: changeRow
    },
    {
      id: "traces", label: "Traces", capability: "watchtower.control", at: "at",
      stats: (shown) => [["Sanctions", shown.filter((row) => row.sanctioned).length]],
      views: () => [ALL, { value: "sanctioned", label: "With a sanction", match: (row) => row.sanctioned }, { value: "plain", label: "Without a sanction", match: (row) => !row.sanctioned }],
      row: (entry) => {
        const charge = entry.sanction_label ?? (entry.sanction && titleCase(entry.sanction));
        const sanction = charge && [charge, entry.amount && formatEddies(entry.amount), entry.minutes && plural(entry.minutes, "minute")].filter(Boolean).join(" · ");
        return {
          at: entry.at, action: charge ? charge.toUpperCase() : "TRACE", tone: charge ? "warning" : "neutral", sanctioned: Boolean(charge), node: "watchtower",
          record: recordCell(subjectOf(entry), entry.affiliation),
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
        at: entry.created_at, action: entry.action, raw: entry, node: "depot",
        record: recordCell(opener(withCount(entry.item_name, entry.units), () => openDepot(entry.item_id)), withSerial(categoryName(entry.item_category), entry.serials.join(", "))),
        changes: logChanges(entry).map(({ label, from, to }) => shift(label, from, to)),
        reason: logReason(entry), actor: agentLabel(entry.actor_name),
        search: [entry.item_name, entry.item_serial, categoryName(entry.item_category), entry.from_name, entry.to_name, entry.reason, entry.changes, entry.purchase_id]
      })
    },
    {
      id: "discord", label: "Discord", capability: "command.override", at: "at", tools: discordTools,
      stats: counts([["Sent", "SENT"], ["Failed", "FAILED"], ["Waiting", "PENDING"]]),
      views: (rows) => valuesOf(rows, (row) => row.area),
      row: (entry) => ({
        at: entry.at, action: entry.status, area: entry.label, node: "command", record: recordCell(entry.summary, entry.label),
        changes: [shift("Attempts", undefined, String(entry.attempts)), entry.sent_at && shift("Delivered", undefined, getWorldDateTimeLabel(entry.sent_at))].filter(Boolean),
        reason: entry.error, actor: agentLabel(entry.actor), search: [entry.summary, entry.label, entry.error]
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
      Object.assign(state, { raw, rows, more: page.more, notice: "", routes: page.routes ?? state.routes });
    } catch (error) {
      if (id !== generation) return;
      state.notice = `Could not load this log. ${error.message}`;
      state.failed = true;
    }
    Object.assign(state, { loading: false, loaded: true });
    if (!rootEl.hidden && active === source) render();
  }

  function render() {
    const available = SOURCES.filter((source) => [source.capability].flat().some(sees));
    active = available.find((source) => source === active) ?? available[0];
    renderViews(sourcesEl, available, { activeId: active?.id, onSelect: (id) => { active = available.find((source) => source.id === id); for (const el of [viewEl, actorEl, nodeEl]) el.value = ""; render(); } });
    if (!active) return;
    const state = stateOf(active);
    if (!state.loaded && !state.loading) void fetchPage(active);
    toolsEl.replaceChildren(...(active.tools?.(state) ?? []));
    const pick = (el, options) => {
      setOptions(el, options);
      el.closest("label").hidden = options.length < 3;
      return options.find((option) => option.value === el.value) ?? ALL;
    };
    const filters = [
      pick(viewEl, active.views(state.rows)),
      pick(actorEl, valuesOf(state.rows.filter((row) => row.actor), (row) => row.actor)),
      pick(nodeEl, valuesOf(state.rows.filter((row) => row.node), (row) => row.node, (node) => node.toUpperCase())),
      pick(periodEl, PERIODS)
    ];
    const matches = textMatcher(searchEl.value);
    const shown = state.rows.filter((row) => filters.every((filter) => filter.match(row)) && matches([...row.search, row.action, row.actor]));
    countStrip([["Entries", shown.length], ...active.stats(shown)], part(rootEl, "stats"));
    fillDays(tableEl, shown, draw, noneShown("entries", state.rows.length, state.notice), ["entry", "entries"], (row) => row.at);
    say(state.failed && shown.length ? state.notice : "");
    moreEl.disabled = state.loading;
    moreEl.hidden = !state.more && !state.failed;
    moreEl.textContent = state.failed ? "Retry" : moreLabel;
  }

  for (const control of [searchEl, viewEl, actorEl, nodeEl, periodEl]) control.addEventListener("input", render);
  moreEl.addEventListener("click", () => {
    if (!active) return;
    void fetchPage(active, stateOf(active).more);
    moreEl.disabled = true;
  });

  function reload() {
    generation += 1;
    states.clear();
    if (!rootEl.hidden) render();
  }

  return {
    render,
    reload,
    reset() {
      generation += 1;
      states.clear();
      active = undefined;
      searchEl.value = "";
      periodEl.value = "";
      toolsEl.replaceChildren();
      say("");
      sourcesEl.replaceChildren();
      tableEl.replaceChildren(tableEl.tHead);
      moreEl.hidden = true;
    }
  };
}
