import { actionBar, button, cell, compose, element, meter, noteRow, part, readout, rowGroup, tagList } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { compareText, formatCount, titleCase } from "../../rules/format.js";
import { DAEMON_VIEWS, daemonRows, serialLabel, unitLabel, viewStats } from "../../rules/armory.js";
import { codexOptions } from "../../rules/codex.js";
import { createItemActions } from "./item-actions.js";
import { createStockSection } from "./stock-section.js";

const NICKNAME_LENGTH = 16;

export function createDaemonsSection(context) {
  const { rootEl, data, rpc, canManage, canRig, getAccess, groups } = context;
  const headEl = part(rootEl, "head");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const registerEl = part(rootEl, "register");
  const kind = groups[0].codex;
  const daemons = createPicker({ keyOf: (row) => row.key, onPick: renderDaemon });
  const spec = () => data.codex.kind(kind);
  const maxLevel = () => spec()?.settings.max_level ?? 1;
  const nameOf = (row) => row.nickname || row.type;
  const isMine = (row) => row.holder === getAccess().userId;

  const matchups = (type) => {
    const entry = data.codex.entry(kind, type);
    return spec() ? [...spec().fields.filter((field) => field.type === "names"), ...spec().backs].map((field) => ({ field, names: entry?.[field.key] ?? [] })) : [];
  };
  const matchupTags = ({ field, names }) => names.length ? tagList(names.map((label) => ({ label, tone: field.tone }))) : element("span", "data-label", "None");

  const section = createStockSection({
    ...context,
    noun: "daemons",
    all: { icon: "daemon", label: "ALL" },
    groups: () => data.codex.entries(kind).map(({ name }) => ({ id: name, label: name })),
    groupOf: (row) => row.type,
    views: DAEMON_VIEWS,
    search: "Search daemon, nickname, serial, or agent…",
    searchFields: (row) => [row.type, row.nickname, row.holderName, row.item?.serial, row.item?.notes],
    getRows: () => daemonRows(data.items, data.daemons),
    stats: (rows) => viewStats(DAEMON_VIEWS, rows, getAccess().userId),
    draw,
    onAdd: () => actions.openAdd("daemon")
  });
  const actions = createItemActions({ ...context, section, onSaved: (id) => daemons.select(id) });

  function draw(shown, emptyText) {
    const columns = [titleCase(spec()?.noun ?? "daemon"), "Level", "Source", ...matchups().map(({ field }) => field.label)];
    headEl.replaceChildren(compose("tr", "", ...columns.map((label) => Object.assign(element("th", "", label), { scope: "col" }))));
    const holders = [...Map.groupBy(shown, (row) => row.holder ?? "")].sort(([a, [x]], [b, [y]]) => !b - !a || compareText(x.holderName, y.holderName));
    const picks = daemons.draw(holders.flatMap(([, rows]) => rows), pickEntry);
    let index = 0;
    listEl.replaceChildren(headEl, ...(holders.length ? holders.map(([, rows]) => rowGroup({ label: rows[0].holderName, count: formatCount(rows.length), columns: columns.length }, rows.map((row) => compose("tr", "",
      cell(picks[index++]),
      cell(row.level ? formatCount(row.level) : "—", "ledger-count"),
      cell(row.item ? unitLabel(row.item) : "Personal"),
      ...matchups(row.type).map((entry) => cell(matchupTags(entry)))
    )))) : [compose("tbody", "", noteRow(emptyText, columns.length))]));
  }

  function pickEntry(row) {
    const node = button("", null, "pick");
    node.append(element("strong", "", nameOf(row)), element("span", "data-label", row.nickname ? row.type : ""));
    return node;
  }

  function openSave(row) {
    const personal = !row?.item;
    section.openChange(row ? nameOf(row) : "Register personal daemon", {
      submitLabel: row ? "Save daemon" : "Register daemon",
      reasonLabel: null,
      fields: [
        ...(personal ? [{ name: "type", label: titleCase(spec()?.noun ?? "type"), type: "select", options: codexOptions(data.codex, kind), required: true, value: row?.type ?? "" }] : []),
        { name: "nickname", label: "Nickname", maxLength: NICKNAME_LENGTH, value: row?.nickname ?? "" },
        { name: "level", label: `Level (1–${maxLevel()})`, type: "number", inputMode: "numeric", min: 1, max: maxLevel(), step: 1, required: true, value: row?.level ?? "" }
      ],
      run: (values) => rpc("armory_daemon_save", { p_id: row?.personal?.id ?? null, p_item_id: row?.item?.id ?? null, p_type: values.type ?? row.type, p_nickname: values.nickname, p_level: Number(values.level) }),
      done: (values, id) => {
        daemons.select(row?.key ?? id);
        return `${values.nickname || values.type || row.type} saved.`;
      }
    });
  }

  const openRemove = (row) => section.openChange(nameOf(row), {
    submitLabel: "Remove daemon",
    reasonLabel: null,
    note: `Remove this personal daemon${isMine(row) ? "" : ` registered by ${row.holderName}`} from the roster?`,
    run: () => rpc("armory_daemon_remove", { p_id: row.personal.id }),
    done: () => `${nameOf(row)} removed.`
  });

  const daemonActions = (row) => row.item
    ? isMine(row) || canManage() ? [["Nickname & level", () => openSave(row)]] : []
    : [...(isMine(row) ? [["Edit", () => openSave(row)]] : []), ...(isMine(row) || data.control ? [["Remove", () => openRemove(row)]] : [])];

  function renderDaemon(row) {
    detailEl.hidden = !row;
    if (!row) return;
    detailEl.replaceChildren(
      compose("header", "sheet-head", element("span", "data-label", [row.type, row.item ? serialLabel(row.item) : "Personal"].join(" // ")), element("h3", "", nameOf(row))),
      readout([
        { term: row.item ? "Holder" : "Owner", description: row.holderName },
        { term: "Level", description: row.level ? meter(row.level, maxLevel()) : "Not recorded" }
      ]),
      ...matchups(row.type).flatMap((entry) => [element("h4", "block-heading", entry.field.label), matchupTags(entry)]),
      ...(row.item ? [actions.readoutFor(row.item), ...(row.item.notes ? [element("p", "note-text", row.item.notes)] : [])] : []),
      ...actionBar([...daemonActions(row), ...(row.item ? actions.actionsFor(row.item) : [])])
    );
  }

  registerEl.addEventListener("click", () => openSave());

  return {
    ...section,
    render() {
      registerEl.hidden = !canRig();
      section.render();
    },
    reveal(item) {
      section.showAll();
      daemons.select(item.id);
    }
  };
}
