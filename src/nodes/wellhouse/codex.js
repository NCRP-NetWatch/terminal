import { actionBar, cell, classify, element, kickerOf, meter, part, pick, portion, portrait, readout, sheetHead, tagsOr, writeTo } from "../../ui/dom.js";
import { createPicker, keepRecord, renderViews } from "../../ui/navigation.js";
import { editTabs } from "../../ui/dialog.js";
import { removalForm } from "../../ui/forms.js";
import { prose } from "../../ui/markdown.js";
import { strictest } from "../../rules/classification.js";
import { formatCount, inTabOrder, textMatcher, titleCase } from "../../rules/format.js";
import { codexFields, codexImageOf, codexSearchFields, groupsOf, headOf, scaleOf, specOf, valueLabel } from "../../rules/codex.js";

const LOADING = "Loading the codex…";
const LONG = new Set(["textarea", "names"]);

export function createCodexSection({ rootEl, dialog, can, clearance, text, getCodex, write, openEntry, related = () => [], actionsOf = () => [] }) {
  const viewsEl = part(rootEl, "groups");
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = kickerOf(rootEl);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (entry) => entry.name, nameOf: (entry) => entry.name, onPick: renderEntry });
  let codex = getCodex();
  let view = "";
  let notice = LOADING;

  const views = () => inTabOrder(codex.kinds.filter((kind) => kind.label));
  const current = () => views().find((kind) => kind.kind === view) ?? views()[0];
  const show = (kind, name = null) => {
    view = kind;
    searchEl.value = "";
    picker.select(name);
  };
  const emptyText = (kind) => notice || (!kind ? "The codex is empty." : kind.entries.length ? `No ${kind.noun}s match this search.` : `No ${kind.noun}s recorded.`);

  const links = (field, names = []) => tagsOr(names.map((name) => ({
    label: name,
    tone: field.tone,
    ...(codex.kind(field.ref)?.label ? { onClick: () => openEntry(field.ref, name), ariaLabel: `Open ${name} in the codex` } : {})
  })));
  const shown = (kind, field, entry) => field.type === "number" ? meter(entry[field.key], scaleOf(kind, field)) : field.type === "names" ? links(field, entry[field.key]) : valueLabel(codex, field, entry);
  const labelOf = (field) => portion(field.label, clearance(field.required_capability), clearance(current()?.required_capability));
  const linked = (field) => codex.kind(field.ref).fields.filter((spec) => spec.type === "textarea");
  const block = (field, holder) => [element("h4", "block-heading", labelOf(field)), field.type === "names" ? links(field, holder[field.key]) : prose(holder[field.key] || "—", "note-text")];
  const columnCell = (kind, field, entry) => field.type === "number" ? cell(formatCount(entry[field.key]), "ledger-count") : cell(shown(kind, field, entry));

  function detail(kind, entry) {
    const brief = kind.fields.filter((field) => !field.head && !LONG.has(field.type));
    const expanded = kind.fields.filter((field) => field.type === "ref").flatMap((field) => {
      const target = codex.entry(field.ref, entry[field.key]);
      return target ? linked(field).map((spec) => block(spec, target)) : [];
    });
    return [
      ...(brief.length ? [readout(brief.map((field) => ({ term: labelOf(field), description: shown(kind, field, entry) })))] : []),
      ...[...kind.fields.filter((field) => LONG.has(field.type)), ...kind.backs].map((field) => block(field, entry)),
      ...expanded
    ].flat();
  }

  async function save(kind, entry, { name, ...details }) {
    let saved;
    return await write("codex_save", { p_kind: kind.kind, p_name: name, p_details: details, p_original: entry?.name ?? null }, (result) => {
      saved = result;
      if (kind.label) picker.select(result);
    }) ?? say(`${saved} saved to the codex.`);
  }

  const remove = async (kind, entry) => await write("codex_remove", { p_kind: kind.kind, p_name: entry.name }) ?? say(`${entry.name} removed from the codex.`);

  const form = (kind, entry) => dialog.form({ submitLabel: `${entry ? "Save" : "Add"} ${kind.noun}`, note: kind.note ?? "", again: !entry && codexFields(codex, kind).filter(({ type }) => type !== "select").map(({ name }) => name), fields: codexFields(codex, kind, entry), run: (values) => save(kind, entry, values) });

  const edit = (kind, entry) => dialog.open({
    kicker,
    title: entry?.name ?? `Add ${kind.noun}`,
    blocks: [entry ? editTabs("codex", titleCase(kind.noun), form(kind, entry), dialog.form(removalForm(kind.noun, "the codex", () => remove(kind, entry), kind.remove_note ?? ""))) : form(kind)]
  });

  const manage = (kind, entry) => can("codex.manage") ? [
    ...(entry ? [["Edit", () => edit(kind, entry)]] : []),
    ...kind.fields.filter((field) => field.type === "ref" && !codex.kind(field.ref)?.label).flatMap((field) => {
      const target = codex.kind(field.ref);
      const linked = entry && codex.entry(field.ref, entry[field.key]);
      return target ? [...(linked ? [[`Edit ${linked.name}`, () => edit(target, linked)]] : []), [`Add ${target.noun}`, () => edit(target)]] : [];
    })
  ] : [];

  function renderEntry(entry) {
    const kind = current();
    detailEl.replaceChildren(...(entry ? [
      sheetHead(headOf(codex, kind, entry), entry.name),
      ...portrait(codexImageOf(kind.kind, entry.name)),
      ...detail(kind, entry)
    ] : [element("p", "intro", emptyText(kind))]), ...actionBar([...(entry ? actionsOf(entry) : []), ...(kind ? manage(kind, entry) : [])]), ...(entry ? related(entry) : []));
  }

  const pickEntry = (entry) => pick(entry.name, current().subtitle ? entry[current().subtitle] ?? "" : "");

  function render() {
    const kind = current();
    const matches = textMatcher(searchEl.value);
    part(rootEl, "intro").textContent = ["wellhouse.codex", "wellhouse.codex.manage"].map(text).filter(Boolean).join(" ");
    renderViews(viewsEl, views().map(({ kind: id, label, entries }) => ({ id, label, count: entries.length })), { activeId: kind?.kind, onSelect: (id) => { show(id); render(); } });
    Object.assign(addEl, { hidden: !kind || !can("codex.manage"), textContent: kind ? `Add ${kind.noun}` : "" });
    searchEl.placeholder = kind ? `Search ${kind.label.toLowerCase()}…` : "";
    classify(rootEl, strictest(kind ? [kind, ...kind.fields, ...kind.fields.filter((field) => field.type === "ref" && codex.kind(field.ref)).flatMap(linked)].map((spec) => clearance(spec.required_capability)) : []));
    picker.drawTable(listEl, {
      head: kind ? [titleCase(kind.noun), ...kind.columns.map((key) => labelOf(specOf(kind, key)))] : [],
      groups: kind ? groupsOf(codex, kind).map(({ label, rows }) => ({ label, rows: rows.filter((entry) => matches(codexSearchFields(codex, kind, entry))) })).filter(({ rows }) => rows.length) : [],
      entry: pickEntry,
      cells: (entry) => kind.columns.map((key) => columnCell(kind, specOf(kind, key), entry)),
      emptyText: emptyText(kind)
    });
  }

  const record = () => {
    const { key = "", label = "" } = picker.record() ?? {};
    return key || (view && view !== views()[0]?.kind) ? { key: `${view || current()?.kind}:${key}`, label } : null;
  };
  const select = (key) => {
    const [kind, ...name] = (key ?? "").split(":");
    show(kind, name.join(":") || null);
  };
  keepRecord(rootEl, { ...picker, record, select });
  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => current() && edit(current()));

  return {
    render,
    all: () => views().flatMap((kind) => kind.entries.map((entry) => ({ kind, entry }))),
    setData() {
      codex = getCodex();
      notice = "";
      render();
    },
    reset() {
      codex = getCodex();
      notice = LOADING;
      view = "";
      searchEl.value = "";
      say("");
      render();
    }
  };
}
