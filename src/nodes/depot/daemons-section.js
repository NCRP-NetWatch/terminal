import { actionBar, cell, compose, element, fillGroups, headRow, meter, part, pick, portrait, readout, rowGroup, tagsOr } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { compareText, formatCount, plural, titleCase } from "../../rules/format.js";
import { DEPOT_DAEMON_VIEWS, RIG_VIEWS, daemonRows, serialLabel, unitLabel, viewStats } from "../../rules/armory.js";
import { codexImageOf, codexOptions } from "../../rules/codex.js";
import { createItemActions } from "./item-actions.js";
import { createStockSection } from "./stock-section.js";

const NICKNAME_LENGTH = 16;

export function createDaemonsSection(context) {
  const { rootEl, data, rpc, canManage, canRig, getAccess, groups, rig = false, intro } = context;
  const headEl = part(rootEl, "head");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const registerEl = part(rootEl, "register");
  const kind = groups[0].codex;
  const views = rig ? RIG_VIEWS : DEPOT_DAEMON_VIEWS;
  const daemons = createPicker({ keyOf: (row) => row.key, onPick: renderDaemon });
  const spec = () => data.codex.kind(kind);
  const maxLevel = () => spec()?.settings.max_level ?? 1;
  const nameOf = (row) => row.nickname || row.type;
  const isMine = (row) => row.holder === getAccess().userId;

  const matchups = (type) => {
    const entry = data.codex.entry(kind, type);
    return spec() ? [...spec().fields.filter((field) => field.type === "names"), ...spec().backs].map((field) => ({ field, names: entry?.[field.key] ?? [] })) : [];
  };
  const matchupTags = ({ field, names }) => tagsOr(names.map((label) => ({ label, tone: field.tone })));

  const section = createStockSection({
    ...context,
    noun: "daemons",
    all: { icon: "daemon", label: "ALL" },
    groups: () => data.codex.entries(kind).map(({ name }) => ({ id: name, label: name })),
    groupOf: (row) => row.type,
    views,
    search: "Search daemon, nickname, serial, or agent…",
    searchFields: (row) => [row.type, row.nickname, row.holderName, row.item?.serial, row.item?.notes],
    getRows: () => daemonRows(data.items, data.daemons).filter((row) => rig ? row.holder : row.item),
    stats: (rows) => viewStats(views, rows, getAccess().userId),
    draw,
    onAdd: () => actions.openAdd("daemon"),
    ...(intro && { intro })
  });
  const actions = rig ? null : createItemActions({ ...context, section, onSaved: (id) => daemons.select(id) });

  function draw(shown, emptyText) {
    const columns = [titleCase(spec()?.noun ?? "daemon"), "Level", "Source", ...matchups().map(({ field }) => field.label)];
    headEl.replaceChildren(headRow(columns));
    const holders = [...Map.groupBy(shown, (row) => row.holder ?? "")].sort(([a, [x]], [b, [y]]) => !b - !a || compareText(x.holderName, y.holderName));
    const picks = daemons.draw(holders.flatMap(([, rows]) => rows), (row) => pick(nameOf(row), row.nickname ? row.type : ""));
    let index = 0;
    fillGroups(listEl, holders.map(([, rows]) => rowGroup({ label: rows[0].holderName, count: formatCount(rows.length), columns: columns.length }, rows.map((row) => compose("tr", "",
      cell(picks[index++]),
      cell(row.level ? formatCount(row.level) : "—", "ledger-count"),
      cell(row.item ? unitLabel(row.item) : "Personal"),
      ...matchups(row.type).map((entry) => cell(matchupTags(entry)))
    )))), emptyText);
  }

  const levelField = (name, label, required, value = "") => ({ name, label: `${label} (1–${maxLevel()})`, type: "number", inputMode: "numeric", min: 1, max: maxLevel(), step: 1, required, value });
  const nicknameField = (name, label, value = "") => ({ name, label, maxLength: NICKNAME_LENGTH, value });

  const openSave = (row) => section.openChange(nameOf(row), {
    submitLabel: "Save daemon",
    reasonLabel: null,
    fields: [
      ...(row.item ? [] : [{ name: "type", label: titleCase(spec()?.noun ?? "type"), type: "select", options: codexOptions(data.codex, kind), required: true, value: row.type }]),
      nicknameField("nickname", "Nickname", row.nickname ?? ""),
      levelField("level", "Level", true, row.level ?? "")
    ],
    run: (values) => rpc("armory_daemon_save", { p_id: row.personal?.id ?? null, p_item_id: row.item?.id ?? null, p_type: values.type ?? row.type, p_nickname: values.nickname, p_level: Number(values.level) }),
    done: (values) => {
      daemons.select(row.key);
      return `${values.nickname || values.type || row.type} saved.`;
    }
  });

  const openRegister = () => section.openChange("Register personal daemons", {
    submitLabel: "Register daemons",
    reasonLabel: null,
    note: "One row per daemon you run, including several of the same type. Nicknames are optional.",
    fields: [{ name: "daemons", label: "Daemons", type: "rows", addLabel: "Add daemon", initialRows: 3, columns: [
      { name: "type", label: titleCase(spec()?.noun ?? "type"), type: "select", options: codexOptions(data.codex, kind) },
      levelField("level", "Level", false),
      nicknameField("nickname", "Nickname")
    ] }],
    run: async ({ daemons: rows }) => {
      if (!rows.length) throw new Error("Add at least one daemon.");
      if (rows.some(({ type, level }) => !type || !level)) throw new Error("Choose a daemon and a level on every row you fill in.");
      return rpc("armory_daemons_register", { p_daemons: rows.map(({ type, level, nickname }) => ({ type, level: Number(level), nickname })) });
    },
    done: (values, ids) => {
      daemons.select(ids[0]);
      return `${plural(ids.length, "daemon")} registered.`;
    }
  });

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
      ...portrait(codexImageOf(kind, row.type)),
      readout([
        { term: row.item ? "Holder" : "Owner", description: row.holderName },
        { term: "Level", description: row.level ? meter(row.level, maxLevel()) : "Not recorded" }
      ]),
      ...matchups(row.type).flatMap((entry) => [element("h4", "block-heading", entry.field.label), matchupTags(entry)]),
      ...(row.item && actions ? [actions.readoutFor(row.item)] : []),
      ...(row.item?.notes ? [element("p", "note-text", row.item.notes)] : []),
      ...actionBar([...daemonActions(row), ...(row.item && actions ? actions.actionsFor(row.item) : [])])
    );
  }

  registerEl?.addEventListener("click", openRegister);

  return {
    ...section,
    render() {
      if (registerEl) registerEl.hidden = !canRig();
      section.render();
    },
    reveal(item) {
      section.showAll();
      daemons.select(item.id);
    }
  };
}
