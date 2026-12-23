import { underInvestigation } from "../../rules/cases.js";
import { tag, cell, compose, element, fillDatalist, fillRows, linkButton, part, statusCell, toned } from "../../ui/dom.js";
import { compareText, foldText, formatCount, sortByControl, textMatcher } from "../../rules/format.js";
import { excerpt } from "../../rules/markdown.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { NETWATCH } from "../../rules/groups.js";
import { isKnownAffiliation, isNetWatch, traceText } from "../../rules/watchtower.js";
import { describe } from "../../ui/tips.js";
import { buildTargetFileView } from "./case-file.js";
import { groupTag } from "./groups.js";

const CASE_FILTER = "under-investigation";
const WANTED_FILTER = "most-wanted";
const RECENT_FILTER = "recent";
const PERSONNEL_FILTER = "personnel";
const RECENT_DAYS = 7;
const LATEST_LENGTH = 140;

export function createWatchtowerDatabase({
  rootEl,
  dialog,
  suggestionLists, text,
  getStatuses,
  getCodes,
  getCharges,
  can,
  clearance,
  findGroup,
  onOpenGroup,
  extraBlocks,
  agreements,
  onAddNote,
  onUpdateTarget,
  onMergeTargets,
  onRefer,
  images,
  casesFor,
  onOpenCase,
  onOpenProfile,
  personnel
}) {
  const totalsEl = part(rootEl, "totals");
  const searchEl = part(rootEl, "search");
  const sortEl = part(rootEl, "sort");
  const bodyEl = part(rootEl, "body");
  const countEl = part(rootEl, "count");
  const fileNoteEl = part(rootEl, "file-note");
  let records = [];
  let shown = "";
  const findByName = (name, except) => records.find((record) => record !== except && foldText(record.name) === foldText(name));
  const wantedOf = (row) => row.wanted && getCodes().of("wanted_priority", row.wanted);

  const reopenAfter = (row, write) => dialog.reopen(write, () => records.find((record) => record.id === row.id), openTarget);

  const groupLink = (affiliation) => {
    const group = findGroup(affiliation);
    if (group) return groupTag(group, affiliation, () => onOpenGroup(group));
    if (isNetWatch(affiliation)) return groupTag(NETWATCH, affiliation);
    return isKnownAffiliation(affiliation) ? affiliation : element("span", "data-label", affiliation || "—");
  };

  function fileContext(row, after = (run) => run()) {
    return {
      text,
      can,
      clearance,
      images,
      codes: getCodes(),
      statuses: getStatuses(),
      roles: getCodes().list("role", row.role),
      grounds: getCodes().list("case_ground"),
      charges: getCharges(),
      wanted: wantedOf(row),
      cases: casesFor(row),
      affiliation: row.affiliation && groupLink(row.affiliation),
      extraBlocks: extraBlocks(row),
      agreements: agreements(),
      actions: {
        onUpdateTarget: (values) => after(() => onUpdateTarget(row, values)),
        onAddEntry: (kind, text, details) => after(() => onAddNote(row, text, kind, details)),
        onMerge(name) {
          const duplicate = findByName(name, row);
          if (!duplicate) throw new Error(foldText(name) === foldText(row.name) ? "Choose a different target file to merge." : "No target file has that name.");
          return after(() => onMergeTargets(row, duplicate));
        },
        onRefer: (values) => after(() => onRefer(row, values)),
        onAddImage: ({ purpose, caption, image }) => after(async () => { await images.upload({ kind: "target", id: row.id, purpose, caption, file: image }); await images.load(); }),
        onRemoveImage: (image) => after(async () => { await images.remove(image); await images.load(); }),
        onOpenCase
      }
    };
  }

  function openTarget(row) {
    if (!can("watchtower.file")) return;
    const context = fileContext(row, (run) => reopenAfter(row, run));
    dialog.open(buildTargetFileView(row, { ...context, extraBlocks: [{ type: "actions", actions: [["Open intelligence profile", () => onOpenProfile(row)], ...(personnel.canOpen(row.personnel) ? [["Open personnel file", () => void personnel.open(row.personnel)]] : [])] }, ...context.extraBlocks] }));
  }

  const targetLink = (row) => personnel.canOpen(row.personnel) ? linkButton(row.name, `Open personnel file for ${row.name}`, () => void personnel.open(row.personnel)) : can("watchtower.file") ? linkButton(row.name, `Open target file for ${row.name}`, () => openTarget(row)) : element("span", "", row.name);

  const latest = (row) => row.lastTrace;
  const since = () => Date.now() - RECENT_DAYS * 86_400_000;
  const FILTERS = {
    "": () => true,
    [CASE_FILTER]: (row) => row.openCases.length > 0,
    [WANTED_FILTER]: (row) => Boolean(row.wanted),
    [PERSONNEL_FILTER]: (row) => Boolean(row.personnel),
    [RECENT_FILTER]: (row) => Date.parse(latest(row)?.addedAt) >= since()
  };
  const inFilter = (row) => (FILTERS[shown] ?? ((record) => record.status === shown))(row);

  function chip(value, label, count, tone, tip) {
    const node = tag({ label, tone, onClick: () => { shown = shown === value ? "" : value; renderChips(); renderRows(); } });
    node.append(` (${formatCount(count)})`);
    node.setAttribute("aria-pressed", String(shown === value));
    node.dataset.value = value;
    return describe(node, tip);
  }

  const countOf = (filter) => records.filter(FILTERS[filter]).length;

  function renderChips() {
    const statuses = getStatuses().list
      .map((status) => [status, records.filter((row) => row.status === status.code).length])
      .filter(([status, count]) => count || !status.retired);
    if (!Object.hasOwn(FILTERS, shown) && !statuses.some(([status]) => status.code === shown)) shown = "";
    const focused = totalsEl.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    totalsEl.replaceChildren(
      chip("", "All targets", records.length),
      chip(RECENT_FILTER, `Traced in ${RECENT_DAYS} days`, countOf(RECENT_FILTER), "case", "Targets with a trace in the last week."),
      chip(WANTED_FILTER, "Most Wanted", countOf(WANTED_FILTER), "danger", "Targets on NODE-04-BRIDEWELL's Most Wanted list."),
      chip(PERSONNEL_FILTER, "Personnel", countOf(PERSONNEL_FILTER), "case", "One record for each NetWatch agent, serving or former."),
      ...statuses.map(([status, count]) => chip(status.code, status.code, count, status.tone, status.description)),
      chip(CASE_FILTER, "Under investigation", countOf(CASE_FILTER), "case", "Targets named in an open case you can read.")
    );
    if (focused !== null) [...totalsEl.children].find((node) => node.dataset.value === focused)?.focus();
  }

  function latestCell(row) {
    const note = latest(row);
    if (!note) return cell("—", "data-label");
    const text = traceText(note);
    return compose("td", "latest-trace", element("b", "", getWorldDateLabel(note.addedAt, "—")), text && element("span", "", excerpt(text, LATEST_LENGTH)), note.route && element("small", "data-label", note.route));
  }

  function renderRows() {
    const matches = textMatcher(searchEl.value);
    const rows = sortByControl(records.filter((row) => inFilter(row) && matches([row.name, row.affiliation, row.roleLabel, row.traces, row.status, row.personnel && "Personnel", wantedOf(row)?.label, ...underInvestigation(row.openCases), ...row.written.map((note) => note.text)])), sortEl.value, {
      numericFields: ["traces", "status", "last"],
      valueOf: { status: (row) => getStatuses().get(row.status)?.sort_order, last: (row) => Date.parse(latest(row)?.addedAt) },
      tiebreak: (a, b) => compareText(a.name, b.name)
    });
    countEl.textContent = rows.length === records.length ? "" : `Showing ${formatCount(rows.length)} of ${formatCount(records.length)}`;

    fillRows(bodyEl, rows.map((row) => {
      const tone = getStatuses().toneOf(row.status);
      const nameButton = targetLink(row);
      if (row.written.length) {
        const marker = element("span", "notes-marker", "*");
        marker.setAttribute("aria-hidden", "true");
        nameButton.append(marker);
      }
      const status = statusCell(row.status, tone);
      describe(status.firstChild, getStatuses().get(row.status)?.description);
      const flags = [...(row.wanted ? [toned(element("small", "data-label", `MOST WANTED · ${wantedOf(row).label}`), "danger")] : []), ...underInvestigation(row.openCases).map((label) => toned(element("small", "data-label", label), "case"))];
      return toned(compose("tr", "", compose("td", "", nameButton, ...flags), compose("td", "", groupLink(row.affiliation ?? ""), row.role && element("small", "", row.roleLabel)), status, cell(formatCount(row.traces), "ledger-count"), latestCell(row)), tone);
    }), "No targets match.");
  }

  function updateSuggestions(extra) {
    for (const [field, listEl] of Object.entries(suggestionLists)) {
      const values = new Map();
      for (const raw of [...(extra[field] ?? []), ...records.map((record) => record[field])]) {
        const value = String(raw ?? "").trim();
        const key = foldText(value);
        if (value && !values.has(key)) values.set(key, value);
      }
      fillDatalist(listEl, [...values.values()].sort(compareText));
    }
  }

  for (const control of [searchEl, sortEl]) control.addEventListener("input", renderRows);

  function setData(data, extra = {}, reset = false) {
    if (reset) {
      shown = "";
      searchEl.value = "";
      sortEl.selectedIndex = 0;
    }
    records = data;
    fileNoteEl.hidden = can("watchtower.file");
    updateSuggestions(extra);
    renderChips();
    renderRows();
  }

  return {
    findByName,
    findById: (id) => records.find((record) => record.id === id),
    traces: () => records.flatMap((record) => record.traceNotes.map((note) => ({ note, record }))),
    openTarget,
    fileContext,
    targetLink,
    groupLink,
    wantedOf,
    setData
  };
}
