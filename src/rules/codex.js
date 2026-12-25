import { compareText, foldText, groupByChoice, slugOf } from "./format.js";

const CHOICE_TYPES = new Set(["select", "flag", "ref"]);
const CODEX_IMAGES = new Set(["daemon/bastion", "daemon/blackwall","daemon/custodian", "daemon/frost", "daemon/ghost", "daemon/leo", "daemon/pyre", "daemon/rot", "daemon/swarm", "daemon/volt"]);
const byOrder = (a, b) => a.sort_order - b.sort_order || compareText(a.name ?? a.kind, b.name ?? b.kind);
const finder = (list, key = "name") => (value) => list.find((entry) => foldText(entry[key]) === foldText(value));

export function createCodex({ kinds: kindRows = [], entries: rows = [] } = {}) {
  const kinds = [...kindRows].sort(byOrder).map((kind) => ({ ...kind, entries: [], backs: [] }));
  const kindOf = finder(kinds, "kind");
  for (const { kind, name, sort_order, details } of [...rows].sort(byOrder)) kindOf(kind)?.entries.push({ kind, name, sort_order, ...details });
  for (const source of kinds) for (const field of source.fields) {
    const target = field.back && kindOf(field.ref);
    if (!target) continue;
    target.backs.push({ ...field.back, type: "names", ref: source.kind });
    for (const entry of target.entries) entry[field.back.key] = source.entries.filter((other) => other[field.key]?.includes(entry.name)).map(({ name }) => name);
  }
  for (const kind of kinds) kind.columns = kind.columns.filter((key) => specOf(kind, key));
  const entries = (kind) => kindOf(kind)?.entries ?? [];
  return { kinds, kind: kindOf, entries, entry: (kind, name) => finder(entries(kind))(name) };
}

export const loadCodex = async (rpc, allowed) => createCodex(allowed ? await rpc("my_codex") : {});

export const specOf = (kind, key) => kind.fields.find((field) => field.key === key) ?? kind.backs.find((back) => back.key === key);

export function codexImageOf(kind, name) {
  const key = `${kind}/${slugOf(name)}`;
  return CODEX_IMAGES.has(key) ? `./assets/codex/${key}.webp` : undefined;
}

function refLabel(codex, kind, name) {
  const subtitle = codex.kind(kind)?.subtitle;
  const value = subtitle && codex.entry(kind, name)?.[subtitle];
  return value ? `${name} · ${value}` : name ?? "";
}

const choicesOf = (codex, field) => field.type === "ref" ? codex.entries(field.ref).map(({ name }) => ({ value: name, label: refLabel(codex, field.ref, name) })) : field.options ?? [];

export const valueLabel = (codex, field, entry) => CHOICE_TYPES.has(field.type)
  ? choicesOf(codex, field).find((choice) => String(choice.value) === String(entry[field.key]))?.label ?? String(entry[field.key] ?? "")
  : String(entry[field.key] ?? "");

export const codexSearchFields = (codex, kind, entry) => [entry.name, ...[...kind.fields, ...kind.backs].flatMap((field) => field.type === "names" ? entry[field.key] ?? [] : [valueLabel(codex, field, entry)])];

export function groupsOf(codex, kind) {
  const field = kind.fields.find((spec) => spec.group);
  if (!field) return [{ label: kind.label, rows: kind.entries }];
  const values = choicesOf(codex, field).map(({ value, label, group }) => ({ value: String(value), label: group ?? label }));
  for (const value of new Set(kind.entries.map((entry) => String(entry[field.key])))) if (!values.some((choice) => choice.value === value)) values.push({ value, label: value });
  return groupByChoice(values, kind.entries, (entry) => String(entry[field.key]));
}

export function networkOf(codex, kind) {
  const linked = (source) => source?.fields.find((field) => field.type === "names" && field.ref === source.kind);
  const base = kind && [kind, ...kind.fields.filter((field) => field.type === "names").map((field) => codex.kind(field.ref))].find(linked);
  if (!base) return null;
  const field = linked(base);
  const feeders = codex.kinds.filter((source) => source !== base).flatMap((source) => source.fields.filter((spec) => spec.type === "names" && spec.ref === base.kind).map((spec) => ({ source, spec })));
  return { base, field, feeders };
}

export const scaleOf = (kind, field) => field.scale ? Math.max(1, ...kind.entries.flatMap((entry) => kind.fields.filter((spec) => spec.scale === field.scale).map((spec) => entry[spec.key] ?? 0))) : field.max;
export const headOf = (codex, kind, entry) => kind.fields.filter((field) => field.head).map((field) => valueLabel(codex, field, entry)).filter(Boolean).join(" // ") || kind.heading || "";
export const codexOptions = (codex, kind) => [{ value: "", label: `Choose ${codex.kind(kind)?.noun ?? ""}`.trim() }, ...codex.entries(kind).map(({ name }) => ({ value: name, label: name }))];

const FORM = {
  text: (field) => ({ maxLength: field.max }),
  textarea: (field) => ({ type: "textarea", rows: 3, maxLength: field.max, rich: true }),
  number: (field) => ({ label: `${field.label} (${field.min}–${field.max})`, type: "number", inputMode: "numeric", min: field.min, max: field.max, step: 1, required: true }),
  select: (field, codex) => ({ type: "select", options: choicesOf(codex, field).map(({ value, label }) => ({ value: String(value), label })) }),
  names: (field, codex, entry) => ({ type: "checkboxes", value: entry?.[field.key] ?? [], options: codex.entries(field.ref).filter((other) => other !== entry).map(({ name }) => ({ value: name, label: name })) })
};
FORM.flag = FORM.select;
FORM.ref = FORM.select;

export const codexFields = (codex, kind, entry) => [{ key: "name", label: "Name", type: "text", max: 60, required: true }, ...kind.fields].map((field) => {
  const spec = { name: field.key, label: field.label, required: Boolean(field.required), ...FORM[field.type]?.(field, codex, entry) };
  return spec.type === "checkboxes" ? spec : { ...spec, value: String(entry?.[field.key] ?? "") };
});
