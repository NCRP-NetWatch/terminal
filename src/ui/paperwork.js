import { writer } from "../db.js";
import { byDay, getWorldDateTimeLabel, getWorldTimeLabel } from "../rules/dates.js";
import { outsideCommission } from "../rules/cases.js";
import { asOptions, formatCount, NONE, noneShown, personOptions, textMatcher, toOptions } from "../rules/format.js";
import { answersFor, choicesFor, initialAnswer, paperCode, paperDecisions, paperStanding, paperText, workflowOf } from "../rules/paperwork.js";
import { classificationField, markTag, readMark, recordMark } from "./classification.js";
import { actionBar, blockHeading, button, codedPick, compose, element, groupHead, named, orEmpty, part, statusLine, tag } from "./dom.js";
import { setOptions } from "./fields.js";
import { createSection } from "./sections.js";
import { renderForm, showField } from "./forms.js";
import { documentPage, markdownDownload } from "./markdown.js";

const EMPTY = { templates: [], records: [], people: [], cases: [] };
const content = (node) => ({ type: "content", content: node });
const restricted = (flow) => workflowOf(flow)?.internal;
const listed = (row) => !row.held && (row.is_mine || !restricted(row.workflow));
const workspaceFlow = (flow) => workflowOf(flow)?.workspace;
const contextName = (flow) => workflowOf(flow)?.label;
const fieldOf = (field, draft) => ({
  name: "answer_" + field.key, label: field.label + (field.required === "yes" ? "" : " (optional)"), required: field.required === "yes",
  type: ({ narrative: "textarea", choice: "select" })[field.type] ?? field.type,
  value: draft[field.key] ?? initialAnswer(field), maxLength: field.type === "narrative" ? 10000 : 500,
  rows: 6, rich: field.type === "narrative", options: [{ value: "", label: "Choose" }, ...asOptions(choicesFor(field))]
});

export function createPaperwork({ dialog, rpc, getAccess, editTemplate }) {
  let data = EMPTY;
  let generation = 0;
  let notice = "Loading forms…";
  const listeners = new Set();
  const drafts = new Map();
  const contexts = new Map();
  let pruning = false;
  function pruneContexts() {
    pruning = false;
    for (const bar of contexts.keys()) if (!bar.isConnected) contexts.delete(bar);
  }
  listeners.add(() => {
    for (const [el, draw] of contexts) {
      if (el.isConnected) draw();
      else contexts.delete(el);
    }
  });
  const redraw = () => listeners.forEach((draw) => draw());
  const allowed = (flow) => data.templates.filter((t) => t.workflow === flow && t.can_use);
  const markings = (...marks) => getAccess().marks.of(...marks)?.label;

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
  const draftKey = (t, ctx) => JSON.stringify([t.id, t.version, ctx.subject, ctx.case, ctx.parent, ctx.agreement, ctx.memo, ctx.trace]);
  const draftLabel = (t, ctx) => drafts.has(draftKey(t, ctx)) ? "Resume " + t.title : t.title;
  function composer(template, ctx, sample = false) {
    const access = getAccess();
    const key = draftKey(template, ctx);
    const draft = sample ? {} : drafts.get(key) ?? {};
    const preview = element("div", "stack paper-preview");
    const ia = restricted(template.workflow);
    const subject = ["intake", "training"].includes(template.workflow) && !ctx.subject;
    const fields = [
      ...(ctx.traces ? [{ name: "trace", label: "Trace", type: "select", searchable: true, required: true, wide: true, value: draft.trace, options: ctx.traces }] : []),
      ...(subject ? [{ name: "subject", label: "Agent concerned", type: "select", searchable: true, value: draft.subject, required: true, options: [{ value: "", label: "Choose an agent" }, ...personOptions(data.people)] }] : []),
      ...(template.workflow === "intake" && !ctx.case && !ctx.agreement && !ctx.memo ? [{ name: "related", label: "Supporting case (optional)", type: "select", searchable: true, value: draft.related, options: [NONE, ...toOptions(outsideCommission(data.cases, access.sees), (row) => row.code + " · " + row.title)] }] : []),
      ...template.fields.map((field) => fieldOf(field, draft.answers ?? {})),
      ...(!ia && (sample || template.can_classify) ? [classificationField("papers", { value: template.classification, owner: template.node })] : [])
    ];
    const form = renderForm({
      fields, submitLabel: "File document",
      note: [template.audience, template.workflow === "intake" && access.text("commission.report")].filter(Boolean).join(" "),
      onSubmit: async (values) => {
        if (sample) return;
        const args = { p_template: template.id, p_version: template.version, p_answers: answersFor(template.fields, values),
          p_subject: ctx.subject || values.subject || null, p_case: ctx.case || Number(values.related) || null,
          p_target: ctx.trace ?? null, p_trace: values.trace ?? null, p_agreement: ctx.agreement ?? null, p_memo: ctx.memo ?? null, p_parent: ctx.parent ?? null, p_classification: readMark(values.classification) ?? template.classification };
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
    const draw = (event) => {
      const values = Object.fromEntries(fields.map(({ name }) => [name, form.elements[name].value]));
      const answers = answersFor(template.fields, values);
      for (const field of template.fields) if (field.when) showField(form, "answer_" + field.key, Object.hasOwn(answers, field.key));
      if (event?.target.name && !sample) drafts.set(key, { ...values, answers });
      const author = { rank: access.rank, name: access.agentName, node: access.homeNode, subnode: access.subnodeAssignment };
      const person = data.people.find((p) => p.user_id === values.subject);
      const related = data.cases.find((c) => c.id === Number(values.related));
      const marking = markings(readMark(values.classification) ?? template.classification, ctx.parentMark, related?.classification);
      const context = [ctx.label, person && [person.rank, person.agent_name].filter(Boolean).join(" "), related && related.code + " · " + related.title].filter(Boolean).join(" · ");
      const source = paperText({ template, answers, author, context, created_at: new Date(), trace_at: values.trace, marking });
      const required = fields.filter((field) => field.required && !form.elements[field.name].disabled);
      const missing = required.filter((field) => !values[field.name].trim());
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
        redraw();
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

  const formActions = (flow, ctx = {}) => allowed(flow).map((t) => [draftLabel(t, ctx), () => start(t, ctx)]);
  const links = new Map();
  const sourceOf = (row) => links.get(row.workflow)?.source?.(row);
  const bodyOf = (copy) => paperText({ ...copy, marking: markings(copy.classification, copy.parent_mark) });

  async function display(row, body, withSource = true) {
    const status = statusLine();
    status.textContent = "Loading document…";
    body.replaceChildren(status);
    try {
      const record = await rpc("paper_read", { p_id: row.id });
      if (!status.isConnected) return;
      const actions = [];
      const source = withSource && sourceOf(row);
      if (source) actions.push([source.label, async () => {
        try {
          await source.open();
          if (body.isConnected) dialog.close();
        } catch (error) {
          status.textContent = error.message;
        }
      }]);
      for (const [title, open] of (record.respond ?? []).flatMap((flow) => formActions(flow, { parent: row.parent_id, label: row.context }))) actions.push([title, open, "button-primary"]);
      if (!restricted(record.template.workflow)) actions.unshift(recordMark("papers", record, paperCode(row.id), async (args) => await write("reclassify", args) ?? display(row, body, withSource), record.parent_mark));
      const deciding = (title, fields, name, args, note) => dialog.formIn(paperCode(row.id))(title, { submitLabel: title, note, fields, run: (values) => write(name, { p_id: row.id, ...args(values) }) });
      if (record.can_release) actions.push([record.shared_at ? "Withdraw release" : "Release to the agent", () => dialog.formIn(paperCode(row.id))(record.template.title, {
        submitLabel: record.shared_at ? "Withdraw release" : "Release to the agent", note: getAccess().text("personnel.release"), fields: [], run: () => write("paper_release", { p_id: row.id, p_shared: !record.shared_at })
      })]);
      const decide = (title, value, required, note) => deciding(title, [{ name: "note", label: required ? "Reason, shown to the agent" : "Note to the agent (optional)", type: "textarea", rows: 3, maxLength: 1000, required }], "paper_decide", ({ note: reason }) => ({ p_decision: value, p_note: reason || null }), note);
      if (record.can_decide) for (const { value, action } of paperDecisions) actions.push([action, () => decide(action, value, value === "DECLINED")]);
      if (record.can_redecide) for (const { value, action } of paperDecisions) if (value !== record.decision) actions.push([`${action} instead`, () => decide(`${action} instead`, value, true, getAccess().text("personnel.redecide"))]);
      actions.push(markdownDownload(async () => bodyOf(await rpc("paper_read", { p_id: row.id })), paperCode(row.id)));
      status.textContent = record.decision ? [paperStanding(row).label, record.decided_by, getWorldDateTimeLabel(record.decided_at), record.decision_note].filter(Boolean).join(" · ") : "";
      body.replaceChildren(...actionBar(actions), status, documentPage(bodyOf(record), row.title), element("small", "data-label", `${record.template.title} · Version ${record.template.version} · ${getWorldDateTimeLabel(record.created_at)}`));
    } catch (error) {
      status.textContent = `Could not open this document. ${error.message}`;
    }
  }

  function read(row) {
    const body = element("div", "stack paper-record");
    dialog.open({ kicker: paperCode(row.id), title: row.title, blocks: [content(body)] });
    return display(row, body);
  }

  function recordPick(row, context = row.context, filed = getWorldDateTimeLabel(row.created_at)) {
    const pick = codedPick({ title: row.title, code: paperCode(row.id), detail: [context, row.author.name, filed].filter(Boolean).join(" · ") });
    const badge = markTag(row.classification, row.parent_mark);
    const standing = paperStanding(row);
    if (badge) pick.prepend(badge);
    if (standing) pick.append(tag(standing));
    pick.addEventListener("click", () => read(row));
    return pick;
  }

  function live(el, draw) {
    if (!pruning) {
      pruning = true;
      queueMicrotask(pruneContexts);
    }
    draw();
    contexts.set(el, draw);
    return el;
  }

  function contextBar(flow, id, label, options) {
    const el = element("div", "paper-actions");
    const ctx = { id, label, ...options, [flow]: id };
    const listing = (text, title, rows) => [`${text} (${rows.length})`, () => dialog.open({ kicker: label, title, blocks: [content(compose("div", "pick-list", ...rows.map((row) => recordPick(row))))] })];
    const draw = () => {
      const actions = options.readOnly ? [] : formActions(flow, ctx);
      const inquiry = ["case", "agreement"].includes(flow);
      if (inquiry && getAccess().can("affairs.internal")) actions.push(...formActions("intake", ctx));
      const records = data.records.filter((r) => r.workflow === flow && r[workflowOf(flow).link] === id);
      if (records.length && !options.actionsOnly) {
        actions.push(listing("Documents", "Filed documents", records));
      }
      const reviews = inquiry ? data.records.filter((r) => r.workflow === "intake" && r[workflowOf(flow).link] === id) : [];
      if (reviews.length) actions.push(listing("Internal Affairs", "Internal Affairs", reviews));
      el.replaceChildren(...actionBar(actions));
    };
    return live(el, draw);
  }

  function templateItem(t, { oversees, admin }) {
    const actions = [];
    if ((workspaceFlow(t.workflow) || t.workflow === "intake") && t.can_use) actions.push([drafts.has(draftKey(t, {})) ? "Resume draft" : "Compose", () => start(t)]);
    const destination = t.can_use && links.get(t.workflow)?.destination?.();
    if (destination) actions.push([destination.label, destination.open]);
    if (admin) actions.push(["Edit", () => edit(t)], ["Duplicate", () => edit({ ...t, id: null, version: null, title: t.title + " (copy)", state: "disabled" })]);
    const detail = [!workspaceFlow(t.workflow) && workflowOf(t.workflow)?.name, oversees && `v${t.version} · ${t.state}`].filter(Boolean).join(" · ");
    return compose("div", "paper-item", compose("div", "stack", element("strong", "", t.title), element("span", "data-label", detail)), markTag(t.classification), ...actionBar(actions));
  }

  function mount(root, node, library = false) {
    const [searchEl, viewEl, catalog, addEl, workspaceEl, stateEl] = ["search", "view", "catalog", "add", "workspace", "state"].map((name) => part(root, name));
    const draw = () => {
      const oversees = library && getAccess().sees("documents.manage");
      const admin = library && getAccess().can("documents.manage");
      const matching = textMatcher(searchEl.value);
      const matches = (row) => (!workspaceEl?.value || workspaceEl.value === row.node) &&
        matching([row.title, row.context, row.node, row.author?.name, contextName(row.workflow), row.author && paperCode(row.id), markings(row.classification, row.parent_mark)]);
      if (library) {
        setOptions(workspaceEl, [{ value: "", label: "All workspaces" }, ...[...new Set([...data.templates, ...data.records.filter(listed)].map((row) => row.node))].sort().map((value) => ({ value, label: value.toUpperCase() }))]);
        stateEl.hidden = !oversees;
        addEl.hidden = !admin;
      }
      const here = (row) => library || (row.node === node && workspaceFlow(row.workflow));
      const forms = data.templates.filter((t) => here(t) && (library || t.can_use) && (oversees || !workflowOf(t.workflow)?.response) && (!oversees || !stateEl.value || t.state === stateEl.value) && matches(t));
      const records = data.records.filter((row) => here(row) && listed(row) && (!viewEl.value || row.is_mine) && matches(row)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const column = (label, noun, total, groups, entry) => compose("section", "stack", blockHeading(label), ...orEmpty(groups.map((group) => compose("div", "pick-list", group.label && groupHead({ label: group.label, count: formatCount(group.rows.length) }, "h3"), ...group.rows.map(entry))), noneShown(noun, total, notice)));
      catalog.replaceChildren(
        column("FORMS", "forms", data.templates.some(here), [...Map.groupBy(forms, (t) => library && t.node.toUpperCase())].map(([label, rows]) => ({ label, rows })), (t) => templateItem(t, { oversees, admin })),
        column("FILED DOCUMENTS", "documents", data.records.some(here), byDay(records, (row) => row.created_at), (row) => recordPick(row, row.context, getWorldTimeLabel(row.created_at)))
      );
    };
    setOptions(viewEl, [{ value: "", label: "All filings" }, { value: "mine", label: "My filings" }]);
    if (library) setOptions(stateEl, [{ value: "enabled", label: "Enabled forms" }, { value: "disabled", label: "Disabled forms" }, { value: "archived", label: "Archived forms" }, { value: "", label: "All forms" }]);
    const controls = [searchEl, viewEl, workspaceEl, stateEl].filter(Boolean);
    for (const control of controls) control.addEventListener("input", draw);
    addEl?.addEventListener("click", () => edit());
    listeners.add(draw);
    return { show: draw, reset() { for (const control of controls) control.value = control === stateEl ? "enabled" : ""; catalog.replaceChildren(); } };
  }

  function placement(root) {
    const node = root.id.replace(/View$/, "");
    const el = createSection({ section: "forms", heading: "FORMS", search: "Search forms and filed documents…", show: "" }, named("div", "catalog", "paper-library"));
    root.append(el);
    return { ...mount(el, node), el, item: { id: "forms", icon: "requests", label: "FORMS", capability: "forms.use" },
      placed: () => data.templates.some((t) => t.can_use && workspaceFlow(t.workflow) && t.node === node) || data.records.some((r) => workspaceFlow(r.workflow) && r.node === node) };
  }

  const startable = () => data.templates.filter((t) => t.can_use && (workspaceFlow(t.workflow) || t.workflow === "intake"));
  return { load, startable: () => startable().map((t) => ({ title: t.title, code: "FORM", detail: t.node.toUpperCase(), words: [contextName(t.workflow)], open: () => start(t) })), placement, mount, contextBar, live, pick: recordPick, formActions, read, display,
    connect: (flow, options) => links.set(flow, options), listen: (draw) => listeners.add(draw),
    records: () => data.records, people: () => data.people, cases: () => data.cases, notice: () => notice,
    reset() { generation++; contexts.clear(); drafts.clear(); data = EMPTY; notice = "Loading forms…"; dialog.close(); redraw(); } };
}
