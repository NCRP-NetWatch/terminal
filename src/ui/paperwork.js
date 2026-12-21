import { writer } from "../db.js";
import { getWorldDateTimeLabel } from "../rules/dates.js";
import { asOptions, NONE, personOptions, toOptions } from "../rules/format.js";
import { answersFor, choicesFor, initialAnswer, paperCode, paperText, workflows } from "../rules/paperwork.js";
import { editTemplate } from "../nodes/collator/form-editor.js";
import { classificationField, combinedMark, reclassifyForm } from "./classification.js";
import { actionBar, blockHeading, button, codedPick, compose, element, marking, orEmpty, part, statusLine } from "./dom.js";
import { renderForm, showField } from "./forms.js";
import { documentPage, markdownDownload } from "./markdown.js";

const EMPTY = { templates: [], records: [], people: [], cases: [] };
const content = (node) => ({ type: "content", content: node });
const index = (rows, draw, empty) => compose("div", "pick-list", ...orEmpty(rows.map(draw), empty));
const recordLabel = (row) => [paperCode(row.id), row.context, getWorldDateTimeLabel(row.created_at)].filter(Boolean).join(" · ");
const restricted = (flow) => ["intake", "review", "decision"].includes(flow);
const contextName = (flow) => workflows.find(({ value }) => value === flow)?.label;
const fieldOf = (field, draft) => ({
  name: "answer_" + field.key, label: field.label + (field.required === "yes" ? "" : " (optional)"), required: field.required === "yes",
  type: ({ narrative: "textarea", choice: "select" })[field.type] ?? field.type,
  value: draft[field.key] ?? initialAnswer(field), maxLength: field.type === "narrative" ? 10000 : 500,
  rows: 6, rich: field.type === "narrative", options: [{ value: "", label: "Choose" }, ...asOptions(choicesFor(field))]
});

export function createPaperwork({ dialog, rpc, getAccess }) {
  let data = EMPTY;
  let generation = 0;
  let notice = "Loading forms…";
  const listeners = new Set();
  const drafts = new Map();
  const contexts = new Map();
  listeners.add(() => {
    for (const [el, draw] of contexts) {
      if (el.isConnected) draw();
      else contexts.delete(el);
    }
  });
  const redraw = () => listeners.forEach((draw) => draw());
  const allowed = (flow) => data.templates.filter((t) => t.workflow === flow && t.can_use);
  const markings = (...keys) => combinedMark(getAccess(), ...keys)?.marking;
  const marked = (...keys) => {
    const spec = combinedMark(getAccess(), ...keys);
    return spec && marking(spec);
  };
  const overview = (row) => compose("div", "stat-row", element("span", "data-label", recordLabel(row)), marked(row.classification, row.parent_mark));

  async function load() {
    const current = ++generation;
    try {
      const result = await rpc("paperwork");
      if (current !== generation) return;
      data = result;
      notice = "";
    } catch (error) {
      if (current !== generation) return;
      data = EMPTY;
      notice = `Could not load forms. ${error.message}`;
      redraw();
      throw error;
    }
    redraw();
  }

  const write = writer(rpc, load);
  function composer(template, ctx, sample = false) {
    const access = getAccess();
    const key = JSON.stringify([template.id, template.version, ctx.id]);
    const draft = sample ? {} : drafts.get(key) ?? {};
    const preview = element("div", "stack paper-preview");
    const ia = restricted(template.workflow);
    const subject = template.workflow === "intake" && !ctx.subject;
    const fields = [
      ...(ctx.traces ? [{ name: "trace", label: "Trace", type: "select", required: true, wide: true, value: draft.trace, options: ctx.traces }] : []),
      ...(subject ? [{ name: "subject", label: "Member concerned", type: "select", value: draft.subject, required: true, options: [{ value: "", label: "Choose a member" }, ...personOptions(data.people)] }] : []),
      ...(template.workflow === "intake" ? [{ name: "related", label: "Supporting case (optional)", type: "select", value: draft.related, options: [NONE, ...toOptions(data.cases, (row) => row.code + " · " + row.title)] }] : []),
      ...template.fields.map((field) => fieldOf(field, draft.answers ?? {})),
      ...(!ia && (sample || template.can_classify) ? [classificationField(access, "papers", draft.classification ?? template.classification)] : [])
    ];
    const form = renderForm({
      fields, submitLabel: "File document",
      note: ia ? "Only COMMAND members cleared for this record can read it." : template.audience,
      onSubmit: async (values) => {
        if (sample) return;
        const args = { p_template: template.id, p_version: template.version, p_answers: answersFor(template.fields, values),
          p_subject: ctx.subject || values.subject || null, p_case: ctx.case || Number(values.related) || null,
          p_target: ctx.trace ?? null, p_trace: values.trace ?? null, p_agreement: ctx.agreement ?? null, p_parent: ctx.parent ?? null, p_classification: (values.classification ?? template.classification) || null };
        let saved;
        const result = await write("paper_file", args, (id) => { saved = id; drafts.delete(key); });
        if (!result && form.isConnected) {
          const row = data.records.find((record) => record.id === saved);
          if (row) return read(row);
          dialog.close();
        }
        return result;
      }
    });
    if (sample) form.querySelector(".form-submit").remove();
    for (const field of template.fields) {
      if (field.hint) form.elements["answer_" + field.key].closest(".field").append(element("small", "data-label", field.hint));
    }
    const progress = element("span", "data-label");
    const draw = () => {
      const values = Object.fromEntries(fields.map(({ name }) => [name, form.elements[name].value]));
      const answers = answersFor(template.fields, values);
      for (const field of template.fields) if (field.when) showField(form, "answer_" + field.key, Object.hasOwn(answers, field.key));
      if (!sample) drafts.set(key, { ...values, answers });
      const author = { rank: access.rank, name: access.agentName, node: access.homeNode, subnode: access.subnodeAssignment };
      const person = data.people.find((p) => p.user_id === values.subject);
      const related = data.cases.find((c) => c.id === Number(values.related));
      const marking = markings(values.classification ?? template.classification, ctx.parentMark, related?.classification);
      const context = [ctx.label, person?.agent_name, related?.code].filter(Boolean).join(" · ");
      const source = paperText({ template, answers, author, context, created_at: new Date(), trace_at: values.trace, marking });
      const required = template.fields.filter((field) => field.required === "yes" && Object.hasOwn(answers, field.key));
      const missing = required.filter((field) => !answers[field.key]);
      progress.textContent = missing.length ? `${required.length - missing.length} / ${required.length} required · Next — ${missing[0].label}` : "Required answers complete";
      preview.replaceChildren(compose("div", "paper-preview-head", blockHeading("DOCUMENT PREVIEW"), progress), documentPage(source, template.title));
    };
    form.addEventListener("input", draw);
    form.addEventListener("change", draw);
    draw();
    if (!sample) {
      const discard = button("Discard draft", () => {
        drafts.delete(key);
        dialog.close();
      });
      form.querySelector(".form-submit").append(discard);
    }
    return compose("div", "paper-composer", form, preview);
  }

  function start(template, ctx = {}) {
    dialog.open({ kicker: ctx.label ?? template.node.toUpperCase(), title: template.title, blocks: [content(composer(template, ctx))] });
  }

  function edit(template) {
    editTemplate({ dialog, access: getAccess(), template, preview: (t) => composer(t, {}, true), save: async (definition) => {
      const result = await write("paper_template_save", { p_id: template?.id ?? null, p_version: template?.version ?? null, p_definition: definition });
      if (!result) dialog.close();
      return result;
    } });
  }

  async function read(row) {
    const status = statusLine();
    const body = compose("div", "stack paper-record", status);
    status.textContent = "Loading document…";
    dialog.open({ kicker: paperCode(row.id), title: row.title, blocks: [content(body)] });
    try {
      const record = await rpc("paper_read", { p_id: row.id });
      if (!body.isConnected) return;
      const render = (copy) => paperText({ ...copy, marking: markings(copy.classification, copy.parent_mark) });
      const source = render(record);
      const actions = compose("div", "document-toolbar", markdownDownload(async () => render(await rpc("paper_read", { p_id: row.id })), paperCode(row.id)));
      if (record.can_classify) actions.append(button("Reclassify", () => dialog.formIn(paperCode(row.id))(record.template.title,
        reclassifyForm(getAccess(), "papers", record, (args) => write("reclassify", args)))));
      body.replaceChildren(actions, documentPage(source, row.title), element("small", "data-label", `${record.template.title} · Version ${record.template.version} · ${getWorldDateTimeLabel(record.created_at)}`));
    } catch (error) {
      status.textContent = `Could not open this document. ${error.message}`;
    }
  }

  function recordPick(row) {
    const pick = codedPick({ title: row.title, code: paperCode(row.id), detail: [row.context, row.author.name, getWorldDateTimeLabel(row.created_at)].filter(Boolean).join(" · ") });
    const badge = marked(row.classification, row.parent_mark);
    if (badge) pick.prepend(badge);
    pick.addEventListener("click", () => read(row));
    return pick;
  }

  function contextual(flow, id, label, options = {}) {
    const ctx = { id, label, ...options, [flow === "personnel" ? "subject" : flow]: id };
    const forms = options.readOnly ? [] : allowed(flow);
    const records = data.records.filter((row) => row.workflow === flow && String(row.origin) === String(id));
    const actions = forms.map((t) => [t.title, () => start(t, ctx)]);
    if (flow === "personnel") for (const t of allowed("intake")) actions.push([t.title, () => start(t, ctx)]);
    if (records.length) actions.push([`Documents (${records.length})`, () => dialog.open({ kicker: label, title: "Filed documents", blocks: [content(index(records, recordPick, ""))] })]);
    return actions;
  }

  function contextBar(...args) {
    const el = element("div", "paper-actions");
    const draw = () => el.replaceChildren(...actionBar(contextual(...args)));
    draw();
    contexts.set(el, draw);
    return el;
  }

  function mount(root, node, library = false) {
    const catalog = part(root, "catalog");
    const search = Object.assign(element("input", "field-search"), { name: node + "_form_search", type: "search", placeholder: "Search forms and filed documents…" });
    search.setAttribute("aria-label", "Search forms and filed documents");
    const draw = () => {
      const admin = library && getAccess().can("documents.manage");
      const matches = (row) => [row.title, row.context, row.node, row.author?.name, row.id && paperCode(row.id)].join(" ").toLowerCase().includes(search.value.trim().toLowerCase());
      const forms = data.templates.filter((t) => (library || (t.node === node && t.workflow === "general" && t.can_use)) && matches(t));
      const records = data.records.filter((r) => !restricted(r.workflow) && (library || (r.node === node && r.workflow === "general")) && matches(r));
      const list = index(forms, (t) => {
        const detail = t.workflow === "general" ? t.node.toUpperCase() : contextName(t.workflow);
        const actions = [];
        if (t.workflow === "general" && t.can_use) actions.push(["Compose", () => start(t)]);
        if (admin) actions.push(["Edit", () => edit(t)], ["Duplicate", () => edit({ ...t, id: null, version: null, title: t.title + " (copy)", state: "disabled" })]);
        return compose("div", "paper-item", compose("div", "stack", element("strong", "", t.title), element("span", "data-label", [detail, admin && `v${t.version} · ${t.state}`].filter(Boolean).join(" · "))), marked(t.classification), ...actionBar(actions));
      }, notice || "No matching forms.");
      if (!catalog.contains(search) || admin !== Boolean(catalog.querySelector(".button-primary"))) catalog.replaceChildren(compose("div", "filter-bar", search, admin && button("Create form", () => edit(), "button-primary")), element("div", "paper-library"));
      catalog.lastElementChild.replaceChildren(compose("section", "stack", blockHeading("TEMPLATES"), list), compose("section", "stack", blockHeading("FILED DOCUMENTS"), index(records, recordPick, notice || "No matching documents.")));
    };
    search.addEventListener("input", draw);
    listeners.add(draw);
    return { show: draw, reset() { search.value = ""; catalog.replaceChildren(); } };
  }

  function placement(root) {
    const node = root.id.replace(/View$/, "");
    const el = compose("section", "stack", compose("div", "section-head", compose("div", "section-head-title", element("h2", "node-title", "FORMS"))), element("div", "stack"));
    el.lastChild.dataset.part = "catalog";
    el.dataset.section = "forms";
    el.hidden = true;
    root.append(el);
    return { ...mount(el, node), el, item: { id: "forms", icon: "requests", label: "FORMS", capability: "documents.view" },
      placed: () => allowed("general").some((t) => t.node === node) || data.records.some((r) => r.workflow === "general" && r.node === node) };
  }

  return { load, placement, mount, contextBar, overview, allowed, start, recordPick, listen: (draw) => listeners.add(draw),
    records: () => data.records, notice: () => notice,
    reset() { generation++; contexts.clear(); drafts.clear(); data = EMPTY; notice = "Loading forms…"; dialog.close(); redraw(); } };
}
