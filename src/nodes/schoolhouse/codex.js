import { actionBar, button, cell, classify, compose, element, meter, part, portion, readout, rowGroup, strictest, tagList, writeTo } from "../../ui/dom.js";
import { createPicker, focusPressed, renderNavButtons } from "../../ui/navigation.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { formatCount, titleCase } from "../../rules/format.js";
import { codexFields, createCodex, groupsOf, headOf, loadCodex, scaleOf, specOf, valueLabel } from "../../rules/codex.js";

const LOADING = "Loading the codex…";
const LONG = new Set(["textarea", "names"]);

export function createCodexSection({ rootEl, dialog, rpc, can, clearance, text }) {
  const navEl = part(rootEl, "groups");
  const headEl = part(rootEl, "head");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = rootEl.querySelector(".kicker").textContent;
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (entry) => entry.name, onPick: renderEntry });
  let codex = createCodex();
  let view = "";
  let notice = LOADING;
  let loadId = 0;

  const views = () => codex.kinds.filter((kind) => kind.label);
  const current = () => views().find((kind) => kind.kind === view) ?? views()[0];
  const show = (kind, name) => {
    view = kind;
    picker.select(name);
    render();
  };

  const links = (field, names = []) => names.length ? tagList(names.map((name) => ({
    label: name,
    tone: field.tone,
    ...(codex.kind(field.ref)?.label ? { onClick: () => { show(field.ref, name); focusPressed(listEl); }, ariaLabel: `Open ${name} in the codex` } : {})
  }))) : element("span", "data-label", "None");
  const shown = (kind, field, entry) => field.type === "number" ? meter(entry[field.key], scaleOf(kind, field)) : field.type === "names" ? links(field, entry[field.key]) : valueLabel(codex, field, entry);
  const labelOf = (field) => portion(field.label, clearance(field.required_capability));
  const linked = (field) => codex.kind(field.ref).fields.filter((spec) => spec.type === "textarea");
  const block = (field, holder) => [element("h4", "block-heading", labelOf(field)), field.type === "names" ? links(field, holder[field.key]) : element("p", "note-text", holder[field.key] || "—")];
  const columnCell = (kind, field, entry) => field?.type === "number" ? cell(formatCount(entry[field.key]), "ledger-count") : cell(field ? shown(kind, field, entry) : "");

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
    const saved = await rpc("codex_save", { p_kind: kind.kind, p_name: name, p_details: details, p_original: entry?.name ?? null }).catch(reloadIfRefused(load));
    if (kind.label) picker.select(saved);
    if (!await reloaded(load)) return RELOAD_FAILED;
    say(`${saved} saved to the codex.`);
  }

  async function remove(kind, entry) {
    await rpc("codex_remove", { p_kind: kind.kind, p_name: entry.name }).catch(reloadIfRefused(load));
    if (!await reloaded(load)) return RELOAD_FAILED;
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
    [`Add ${kind.noun}`, () => edit(kind)],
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
      ...detail(kind, entry)
    ] : [element("p", "intro", notice || (kind ? `No ${kind.noun}s recorded.` : "The codex is empty."))]), ...(kind ? manage(kind, entry) : []));
  }

  function pickEntry(entry) {
    const node = button("", null, "pick");
    const subtitle = current().subtitle;
    node.append(element("strong", "", entry.name), element("span", "data-label", subtitle ? entry[subtitle] ?? "" : ""));
    return node;
  }

  function render() {
    const kind = current();
    part(rootEl, "intro").textContent = ["schoolhouse.codex", "schoolhouse.codex.manage"].map(text).filter(Boolean).join(" ");
    renderNavButtons(navEl, views().map(({ kind: id, label, entries }) => ({ id, label: `${label} (${formatCount(entries.length)})` })), { activeId: kind?.kind, onSelect: (id) => show(id) });
    const columns = kind ? [titleCase(kind.noun), ...kind.columns.map((key) => specOf(kind, key) ? labelOf(specOf(kind, key)) : key)] : [];
    classify(rootEl, strictest(kind ? [...kind.fields, ...kind.fields.filter((field) => field.type === "ref" && codex.kind(field.ref)).flatMap(linked)].map((field) => clearance(field.required_capability)) : []));
    headEl.replaceChildren(compose("tr", "", ...columns.map((label) => Object.assign(element("th", "", label), { scope: "col" }))));
    const groups = kind ? groupsOf(codex, kind) : [];
    const picks = picker.draw(groups.flatMap(({ rows }) => rows), pickEntry);
    let index = 0;
    listEl.replaceChildren(headEl, ...groups.map(({ label, rows }) => rowGroup({ label, count: formatCount(rows.length), columns: columns.length }, rows.map((entry) => compose("tr", "", cell(picks[index++]), ...kind.columns.map((key) => columnCell(kind, specOf(kind, key), entry)))))));
  }

  async function load() {
    const id = ++loadId;
    const next = await loadCodex(rpc, can("codex.view"));
    if (id !== loadId) return;
    codex = next;
    notice = "";
    render();
  }

  return {
    load,
    show: render,
    hide() {},
    reset() {
      loadId += 1;
      codex = createCodex();
      notice = LOADING;
      view = "";
      say("");
      render();
    }
  };
}
