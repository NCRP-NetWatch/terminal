import { button, cell, compose, dataTable, element, kickerOf, linkButton } from "../../ui/dom.js";
import { showField } from "../../ui/forms.js";
import { NONE, formatCount, plural, toOptions } from "../../rules/format.js";
import { DAEMON_CATEGORY, MODEL_CATEGORIES, modelUnits, rankLimitLabel, typeGroups, typeList } from "../../rules/armory.js";
import { NOTES_FIELD, ledgerItem, thumbnail } from "./item-fields.js";

const NEW = "new";
const typeName = (category) => `type_${category}`;
const isDaemon = ({ category }) => category === DAEMON_CATEGORY.id;
const rankField = ({ ranks, control }) => control ? [{ name: "minimum_rank", label: "Rank limit", type: "select", options: [NONE, ...ranks.slice(1).map((value) => ({ value, label: rankLimitLabel(ranks, value) }))] }] : [];

const newDaemons = ({ codex, models }) => codex.entries(DAEMON_CATEGORY.codex)
  .filter(({ name, origin }) => origin !== "FORGED" && !models.some((model) => isDaemon(model) && model.name === name))
  .map(({ name }) => ({ value: `${DAEMON_CATEGORY.id}:${name}`, label: name }));

export function modelPick(data, groups, field = {}) {
  const daemons = groups.includes(DAEMON_CATEGORY);
  const models = data.models.filter((model) => groups.some(({ id }) => id === model.category));
  const listed = typeGroups(models, data.codes).flatMap(({ rows }) => rows).map(({ id, label }) => ({ value: String(id), label }));
  return { name: "model", label: "Model", type: "select", required: true, wide: true, searchable: true, ...field, options: [{ value: "", label: `Choose ${daemons && groups.length === 1 ? "daemon" : "model"}` }, ...(groups.length > Number(daemons) ? [{ value: NEW, label: "New model…" }] : []), ...listed, ...(daemons ? newDaemons(data) : [])] };
}

export const modelFields = (data, groups, images) => [
  ...(groups.length > 1 ? [{ name: "category", label: "Category", type: "select", options: toOptions(groups) }] : []),
  ...groups.map(({ id }) => ({ name: typeName(id), label: "Item type", type: "select", options: [NONE, ...data.codes.list(typeList(id))] })),
  { name: "maker", label: "Maker", list: "depotMakerSuggestions", maxLength: 40 },
  { name: "name", label: "Model name", maxLength: 80, required: true },
  ...rankField(data),
  ...(images ? [images.field("Picture", { profile: "item" })] : [])
];

const categoryIn = (values, groups) => values.category ?? groups[0].id;
export const isNewModel = (values) => values.model === NEW;

export function showModelFields(values, form, groups, shown = true) {
  for (const name of ["category", "maker", "name", "minimum_rank", "image"]) if (form.elements[name]) showField(form, name, shown);
  for (const { id } of groups) showField(form, typeName(id), shown && id === categoryIn(values, groups));
}

const readModel = (values, groups) => {
  const category = categoryIn(values, groups);
  return { category, type: values[typeName(category)], maker: values.maker, name: values.name, minimum_rank: values.minimum_rank };
};

export function chosenModel(values, groups) {
  if (isNewModel(values)) return readModel(values, groups);
  const [category, name] = values.model.split(/:(.*)/s);
  return name ? { category, name } : { id: Number(values.model) };
}

export const modelLabel = (data, values) => isNewModel(values) ? [values.maker, values.name].filter(Boolean).join(" ") : data.models.find(({ id }) => String(id) === values.model)?.label ?? values.model.split(/:(.*)/s)[1];

export const savePicture = (images, kind, id, file) => file ? images.upload({ kind, id, purpose: "portrait", file }).then(() => "", (error) => ` The picture was not saved. ${error.message}`) : "";

export function createModelActions({ rootEl, dialog, data, rpc, images, groups, canManage }, section) {
  const pictureOf = (model) => images.portraitOf("model", model.id);

  function openEdit(model) {
    const daemon = isDaemon(model);
    const known = { ...model, [typeName(model.category)]: model.type };
    const fields = daemon ? rankField(data) : modelFields(data, MODEL_CATEGORIES, images).map((field) => field.name === typeName(model.category) ? { ...field, options: [NONE, ...data.codes.list(typeList(model.category), model.type)] } : field);
    const count = modelUnits(data.items, model.id).length;
    section.openChange(model.label, {
      code: "MODEL",
      submitLabel: "Save model",
      note: [`The change applies to ${count ? `all ${plural(count, "unit")} on record` : "the model"}.`, data.control && model.category === "WEAPON" ? "A rank limit of None makes this a duty weapon, which an agent of any rank may request (SOP G.1.2)." : ""].filter(Boolean).join(" "),
      reasonLabel: null,
      fields: [...fields, NOTES_FIELD].map((field) => field.type === "file" ? { ...field, label: pictureOf(model) ? "Replace picture" : field.label } : { ...field, value: known[field.name] ?? "" }),
      onChange: (values, form) => { if (!daemon) showModelFields(values, form, MODEL_CATEGORIES); },
      async run(values) {
        const next = { ...(daemon ? { category: model.category, name: model.name, minimum_rank: values.minimum_rank } : readModel(values, MODEL_CATEGORIES)), notes: values.notes };
        const changed = Object.entries(next).some(([key, value]) => value !== undefined && value !== (model[key] ?? ""));
        if (!changed && !values.image) throw new Error("No changes to save.");
        if (changed) await rpc("armory_model_save", { p_id: model.id, p_category: next.category, p_type: next.type ?? null, p_maker: next.maker ?? null, p_name: next.name, p_minimum_rank: next.minimum_rank ?? null, p_notes: next.notes });
        return savePicture(images, "model", model.id, values.image);
      },
      done: (values, missed) => `${daemon ? model.label : [values.maker, values.name].filter(Boolean).join(" ")} updated.${missed}`
    });
  }

  function openRetire(model) {
    section.openChange(model.label, {
      code: "MODEL",
      submitLabel: "Retire model",
      note: "Retire this model? It stays on every work order, request and log entry that names it, and is no longer offered. Adding the same model again restores it.",
      reasonLabel: null,
      run: () => rpc("armory_model_retire", { p_id: model.id }),
      done: () => `${model.label} retired.`
    });
  }

  const removePicture = (model) => section.openChange(model.label, {
    code: "MODEL",
    submitLabel: "Remove picture",
    note: "Remove the picture of this model?",
    reasonLabel: null,
    run: () => images.remove(pictureOf(model)),
    done: () => `Picture of ${model.label} removed.`
  });

  const listed = () => data.models.filter((model) => groups.some(({ id }) => id === model.category));

  function openList() {
    const rows = typeGroups(listed(), data.codes).flatMap(({ label, rows: models }) => models.map((model) => {
      const units = modelUnits(data.items, model.id).length;
      const actions = [["Edit", openEdit], ...(pictureOf(model) ? [["Remove picture", removePicture]] : []), ...(data.control && !units ? [["Retire", openRetire]] : [])];
      return compose("tr", "", ledgerItem(thumbnail(images, model), model.label, label), cell(model.minimum_rank ? rankLimitLabel(data.ranks, model.minimum_rank) : "None"), cell(formatCount(units), "ledger-count"), cell(compose("div", "button-row", ...actions.map(([text, open]) => button(text, () => open(model))))));
    }));
    dialog.open({
      kicker: `${kickerOf(rootEl)} // MODELS`,
      title: "Item models",
      blocks: [{ type: "content", content: compose("div", "stack", element("p", "form-note", "Each model holds the name, type, rank limit and picture of all its units. A model with no units and no open work order may be retired."), dataTable(["Model", "Rank limit", "Units", "Action"], rows, { name: "Item models", className: "ledger", emptyText: "No models recorded." })) }]
    });
  }

  return {
    stat: () => {
      const count = listed().length;
      return ["Models", canManage() ? linkButton(formatCount(count), `Manage item models, ${plural(count, "model")}`, openList) : count];
    },
    actionsFor: (model) => canManage() ? [["Edit model", () => openEdit(model)]] : []
  };
}
