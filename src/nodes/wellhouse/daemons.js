import { actionBar, cell, element, part, pick, portrait, sheetHead } from "../../ui/dom.js";
import { createDaemonDetails } from "../../ui/daemons.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { createStockSection } from "../../ui/stock-section.js";
import { compareText, formatCount, titleCase } from "../../rules/format.js";
import { DAEMON_CATEGORY, RIG_VIEWS, daemonRows, serialLabel, unitLabel, viewStats } from "../../rules/armory.js";
import { codexImageOf } from "../../rules/codex.js";

const kind = DAEMON_CATEGORY.codex;

export function createDaemonsSection(context) {
  const { rootEl, data, canRig, getAccess } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const registerEl = part(rootEl, "register");
  const daemons = createPicker({ keyOf: (row) => row.key, nameOf: (row) => nameOf(row), onPick: renderDaemon });
  const section = createStockSection({
    ...context,
    noun: "daemons",
    all: { icon: "daemon", label: "ALL" },
    groups: () => data.codex.entries(kind).map(({ name }) => ({ id: name, label: name })),
    groupOf: (row) => row.type,
    views: RIG_VIEWS,
    searchFields: (row) => [row.type, row.nickname, row.holderName, row.item?.serial, row.item?.notes],
    getRows: () => daemonRows(data.items, data.daemons).filter((row) => row.holder),
    stats: (rows) => viewStats(RIG_VIEWS, rows, getAccess().userId),
    draw
  });
  const { daemonActions, details, matchups, matchupTags, nameOf, openRegister, spec } = createDaemonDetails(context, section, daemons.select);

  function draw(shown, emptyText) {
    const groups = [...Map.groupBy(shown, (row) => row.holder).values()]
      .map((rows) => ({ label: rows[0].holderName, rows })).sort((a, b) => compareText(a.label, b.label));
    daemons.drawTable(listEl, {
      head: [titleCase(spec()?.noun ?? "daemon"), "Level", "Source", ...matchups().map(({ field }) => field.label)],
      groups,
      entry: (row) => pick(nameOf(row), row.nickname ? row.type : ""),
      cells: (row) => [cell(row.level ? formatCount(row.level) : "—", "ledger-count"), cell(row.item ? unitLabel(row.item) : "Personal"), ...matchups(row.type).map((entry) => cell(matchupTags(entry)))],
      emptyText
    });
  }

  function renderDaemon(row) {
    detailEl.hidden = !row;
    if (!row) return;
    detailEl.replaceChildren(
      sheetHead([row.type, row.item ? serialLabel(row.item) : "Personal"].join(" // "), nameOf(row)),
      ...portrait(codexImageOf(kind, row.type)),
      ...details(row),
      ...(row.item?.notes ? [element("p", "note-text", row.item.notes)] : []),
      ...actionBar(daemonActions(row))
    );
  }

  registerEl?.addEventListener("click", openRegister);

  keepRecord(rootEl, daemons, (key) => {
    section.showAll();
    daemons.select(key);
  });
  return {
    ...section,
    render() {
      if (registerEl) registerEl.hidden = !canRig();
      section.render();
    }
  };
}
