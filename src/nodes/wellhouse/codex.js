import { actionBar, cell, classify, compose, element, fillGroups, headRow, meter, part, pick, portion, portrait, readout, rowGroup, strictest, tagsOr, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed, renderNavButtons } from "../../ui/navigation.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { formatCount, textMatcher, titleCase } from "../../rules/format.js";
import { codexFields, codexImageOf, codexSearchFields, groupsOf, headOf, scaleOf, specOf, valueLabel } from "../../rules/codex.js";

const LOADING = "Loading the codex…";
const LONG = new Set(["textarea", "names"]);

export function createCodexSection({ rootEl, dialog, rpc, can, clearance, text, getCodex, reload }) {
  const navEl = part(rootEl, "groups");
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const headEl = part(rootEl, "head");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = rootEl.querySelector(".kicker").textContent;
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (entry) => entry.name, onPick: renderEntry });
  let codex = getCodex();
  let view = "";
  let notice = LOADING;

  const views = () => codex.kinds.filter((kind) => kind.label);
  const current = () => views().find((kind) => kind.kind === view) ?? views()[0];
  const show = (kind, name) => {
    view = kind;
    searchEl.value = "";
    picker.select(name);
    render();
  };
  const emptyText = (kind) => notice || (!kind ? "The codex is empty." : kind.entries.length ? `No ${kind.noun}s match this search.` : `No ${kind.noun}s recorded.`);

  const links = (field, names = []) => tagsOr(names.map((name) => ({
    label: name,
    tone: field.tone,
    ...(codex.kind(field.ref)?.label ? { onClick: () => { show(field.ref, name); focusPressed(listEl); }, ariaLabel: `Open ${name} in the codex` } : {})
  })));
  const shown = (kind, field, entry) => field.type === "number" ? meter(entry[field.key], scaleOf(kind, field)) : field.type === "names" ? links(field, entry[field.key]) : valueLabel(codex, field, entry);
  const labelOf = (field) => portion(field.label, clearance(field.required_capability), clearance(current()?.required_capability));
  const linked = (field) => codex.kind(field.ref).fields.filter((spec) => spec.type === "textarea");
  const block = (field, holder) => [element("h4", "block-heading", labelOf(field)), field.type === "names" ? links(field, holder[field.key]) : element("p", "note-text", holder[field.key] || "—")];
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
    const saved = await rpc("codex_save", { p_kind: kind.kind, p_name: name, p_details: details, p_original: entry?.name ?? null }).catch(reloadIfRefused(reload));
    if (kind.label) picker.select(saved);
    if (!await reloaded(reload)) return RELOAD_FAILED;
    say(`${saved} saved to the codex.`);
  }

  async function remove(kind, entry) {
    await rpc("codex_remove", { p_kind: kind.kind, p_name: entry.name }).catch(reloadIfRefused(reload));
    if (!await reloaded(reload)) return RELOAD_FAILED;
    say(`${entry.name} removed from the codex.`);
  }

  const form = (kind, entry) => dialog.form({ submitLabel: `${entry ? "Save" : "Add"} ${kind.noun}`, note: kind.note ?? "", fields: codexFields(codex, kind, entry), run: (values) => save(kind, entry, values) });

  const edit = (kind, entry) => dialog.open({
    kicker,
    title: entry?.name ?? `Add ${kind.noun}`,
    blocks: [entry ? { type: "tabs", id: "codex", heading: titleCase(kind.noun), tabs: [
      { id: "edit", label: "Edit", block: form(kind, entry) },
      { id: "remove", label: "Remove", block: dialog.form({ submitLabel: `Remove ${kind.noun}`, note: kind.remove_note ?? "", fields: [], run: () => remove(kind, entry) }) }
    ] } : form(kind)]
  });

  const manage = (kind, entry) => can("codex.manage") ? actionBar([
    ...(entry ? [["Edit", () => edit(kind, entry)]] : []),
    ...kind.fields.filter((field) => field.type === "ref" && !codex.kind(field.ref)?.label).flatMap((field) => {
      const target = codex.kind(field.ref);
      const linked = entry && codex.entry(field.ref, entry[field.key]);
      return target ? [...(linked ? [[`Edit ${linked.name}`, () => edit(target, linked)]] : []), [`Add ${target.noun}`, () => edit(target)]] : [];
    })
  ]) : [];

  function renderEntry(entry) {
    const kind = current();
    detailEl.replaceChildren(...(entry ? [
      compose("header", "sheet-head", element("span", "data-label", headOf(codex, kind, entry)), element("h3", "", entry.name)),
      ...portrait(codexImageOf(kind.kind, entry.name)),
      ...detail(kind, entry)
    ] : [element("p", "intro", emptyText(kind))]), ...(kind ? manage(kind, entry) : []));
  }

  const pickEntry = (entry) => pick(entry.name, current().subtitle ? entry[current().subtitle] ?? "" : "");

  function render() {
    const kind = current();
    const matches = textMatcher(searchEl.value);
    part(rootEl, "intro").textContent = ["wellhouse.codex", "wellhouse.codex.manage"].map(text).filter(Boolean).join(" ");
    renderNavButtons(navEl, views().map(({ kind: id, label, entries }) => ({ id, label: `${label} (${formatCount(entries.length)})` })), { activeId: kind?.kind, onSelect: (id) => show(id) });
    Object.assign(addEl, { hidden: !kind || !can("codex.manage"), textContent: kind ? `Add ${kind.noun}` : "" });
    searchEl.placeholder = kind ? `Search ${kind.label.toLowerCase()}…` : "";
    const columns = kind ? [titleCase(kind.noun), ...kind.columns.map((key) => labelOf(specOf(kind, key)))] : [];
    classify(rootEl, strictest(kind ? [kind, ...kind.fields, ...kind.fields.filter((field) => field.type === "ref" && codex.kind(field.ref)).flatMap(linked)].map((spec) => clearance(spec.required_capability)) : []));
    headEl.replaceChildren(headRow(columns));
    const groups = kind ? groupsOf(codex, kind).map(({ label, rows }) => ({ label, rows: rows.filter((entry) => matches(codexSearchFields(codex, kind, entry))) })).filter(({ rows }) => rows.length) : [];
    const picks = picker.draw(groups.flatMap(({ rows }) => rows), pickEntry);
    let index = 0;
    fillGroups(listEl, groups.map(({ label, rows }) => rowGroup({ label, count: formatCount(rows.length), columns: columns.length }, rows.map((entry) => compose("tr", "", cell(picks[index++]), ...kind.columns.map((key) => columnCell(kind, specOf(kind, key), entry)))))), emptyText(kind));
  }

  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", () => current() && edit(current()));

  return {
    render,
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
