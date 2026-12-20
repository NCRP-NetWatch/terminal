import { actionBar, blockHeading, cell, element, meter, part, pick, portrait, readout, sheetHead, tagsOr } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { compareText, formatCount, plural, titleCase } from "../../rules/format.js";
import { DAEMON_CATEGORY, RIG_VIEWS, daemonRows, serialLabel, unitLabel, viewStats } from "../../rules/armory.js";
import { codexImageOf, codexOptions } from "../../rules/codex.js";
import { createStockSection } from "./stock-section.js";

const NICKNAME_LENGTH = 16;

const kind = DAEMON_CATEGORY.codex;

export function createDaemonDetails({ data, rpc, canManage, getAccess }, section, select) {
  const spec = () => data.codex.kind(kind);
  const deployable = () => codexOptions(data.codex, kind).filter(({ value }) => !value || data.codex.entry(kind, value)?.origin !== "FORGED");
  const maxLevel = () => spec()?.settings.max_level ?? 1;
  const nameOf = (row) => row.nickname || row.type;
  const isMine = (row) => row.holder === getAccess().userId;

  const matchups = (type) => {
    const entry = data.codex.entry(kind, type);
    return spec() ? [...spec().fields.filter((field) => field.type === "names"), ...spec().backs].map((field) => ({ field, names: entry?.[field.key] ?? [] })) : [];
  };
  const matchupTags = ({ field, names }) => tagsOr(names.map((label) => ({ label, tone: field.tone })));

  const levelField = (name, label, required, value = "") => ({ name, label: `${label} (1–${maxLevel()})`, type: "number", inputMode: "numeric", min: 1, max: maxLevel(), step: 1, required, value });
  const nicknameField = (name, label, value = "") => ({ name, label, maxLength: NICKNAME_LENGTH, value });

  const openSave = (row) => section.openChange(nameOf(row), {
    submitLabel: "Save daemon",
    reasonLabel: null,
    fields: [
      ...(row.item ? [] : [{ name: "type", label: titleCase(spec()?.noun ?? "type"), type: "select", options: deployable(), required: true, value: row.type }]),
      nicknameField("nickname", "Nickname", row.nickname ?? ""),
      levelField("level", "Level", true, row.level ?? "")
    ],
    run: (values) => rpc("armory_daemon_save", { p_id: row.personal?.id ?? null, p_item_id: row.item?.id ?? null, p_type: values.type ?? row.type, p_nickname: values.nickname, p_level: Number(values.level) }),
    done: (values) => {
      select(row.key);
      return `${values.nickname || values.type || row.type} saved.`;
    }
  });

  const openRegister = () => section.openChange("Register personal daemons", {
    submitLabel: "Register daemons",
    reasonLabel: null,
    note: "One row per daemon. Blackwall daemons cannot be registered or deployed, including retained items (SOP G.5.4).",
    fields: [{ name: "daemons", label: "Daemons", type: "rows", addLabel: "Add daemon", initialRows: 3, columns: [
      { name: "type", label: titleCase(spec()?.noun ?? "type"), type: "select", options: deployable() },
      levelField("level", "Level", false),
      nicknameField("nickname", "Nickname")
    ] }],
    run: async ({ daemons: rows }) => {
      if (!rows.length) throw new Error("Add at least one daemon.");
      if (rows.some(({ type, level }) => !type || !level)) throw new Error("Choose a daemon and a level on every row you fill in.");
      return rpc("armory_daemons_register", { p_daemons: rows.map(({ type, level, nickname }) => ({ type, level: Number(level), nickname })) });
    },
    done: (values, ids) => {
      select(ids[0]);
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

  const daemonActions = (row) => data.codex.entry(kind, row.type)?.origin === "FORGED" ? [] : row.item
    ? isMine(row) || canManage() ? [["Nickname & level", () => openSave(row)]] : []
    : [...(isMine(row) ? [["Edit", () => openSave(row)]] : []), ...(isMine(row) || data.control ? [["Remove", () => openRemove(row)]] : [])];

  const details = (row) => [
    readout([
      { term: row.item ? "Holder" : "Owner", description: row.holderName },
      { term: "Level", description: row.level ? meter(row.level, maxLevel()) : "Not recorded" }
    ]),
    ...matchups(row.type).flatMap((entry) => [blockHeading(entry.field.label), matchupTags(entry)]),
  ];

  return { daemonActions, details, matchups, matchupTags, nameOf, openRegister, spec };
}

export function createDaemonsSection(context) {
  const { rootEl, data, canRig, getAccess } = context;
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const registerEl = part(rootEl, "register");
  const daemons = createPicker({ keyOf: (row) => row.key, onPick: renderDaemon });
  const section = createStockSection({
    ...context,
    noun: "daemons",
    all: { icon: "daemon", label: "ALL" },
    groups: () => data.codex.entries(kind).map(({ name }) => ({ id: name, label: name })),
    groupOf: (row) => row.type,
    views: RIG_VIEWS,
    search: "Search daemon, nickname, serial, or agent…",
    searchFields: (row) => [row.type, row.nickname, row.holderName, row.item?.serial, row.item?.notes],
    getRows: () => daemonRows(data.items, data.daemons).filter((row) => row.holder),
    stats: (rows) => viewStats(RIG_VIEWS, rows, getAccess().userId),
    draw
  });
  const { daemonActions, details, matchups, matchupTags, nameOf, openRegister, spec } = createDaemonDetails(context, section, daemons.select);

  function draw(shown, emptyText) {
    const groups = [...Map.groupBy(shown, (row) => row.holder ?? "")]
        .sort(([a, [x]], [b, [y]]) => !b - !a || compareText(x.holderName, y.holderName))
        .map(([, rows]) => ({ label: rows[0].holderName, rows }));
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
