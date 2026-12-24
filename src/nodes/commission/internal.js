import { writer } from "../../db.js";
import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { PROCEEDING, awaits, holds, internalSearch, prepareInternal, reportKey, stageOf } from "../../rules/commission.js";
import { agreementCode } from "../../rules/agreements.js";
import { caseCode, memoCode } from "../../rules/cases.js";
import { NONE, codedTitle, formatCount, formatList, noneShown, personOptions, textMatcher, toOptions } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { notesList, renderBlock } from "../../ui/dialog.js";
import { actionBar, blockHeading, button, codedPick, compose, countStrip, element, linkButton, part, phases, recordHead, toned, writeTo } from "../../ui/dom.js";
import { fileTabs } from "../../ui/dossier.js";
import { setOptions } from "../../ui/fields.js";
import { documentBlock, documentSheet } from "../../ui/markdown.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";

const LOADING = "Loading cases…";
const EMPTY = { cases: [], reports: [], officers: [], codes: createCodeBook(), canOpen: false };
const PRIMARY = "button-primary";
const NEXT_FORM = { NOTICE: "notice", DECIDE: "decision", RECONSIDER: "decision" };
const VIEWS = [
  { label: "Open cases", match: (item) => item.open },
  { label: "Assigned to me", match: holds },
  { label: "Decided or closed", match: (item) => !item.open },
  { label: "All cases", match: () => true }
];

export function createInternal({ rootEl, dialog, rpc, history, paperwork, images, getAccess, can, sees, text, openCase, openRecord, personnel, entries, openEntry }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const detailEl = part(rootEl, "detail");
  const actionsEl = part(rootEl, "actions");
  const addEl = part(rootEl, "add");
  const say = writeTo(part(rootEl, "status"));
  const keyOf = (row) => row.agents ? row.id : reportKey(row.id);
  const picker = createPicker({ keyOf, nameOf: (row) => row.code ?? paperCode(row.id), onPick: show });
  const views = new Map();
  let data = EMPTY;
  let notice = LOADING;
  let loadId = 0;

  const readable = () => sees("affairs.internal") || can("affairs.officer");
  async function load() {
    if (!readable()) return;
    const id = ++loadId;
    const [next] = await Promise.all([rpc("internal_cases"), images.load().catch(console.error)]);
    if (id !== loadId) return;
    data = { cases: prepareInternal(next.cases), reports: next.reports, officers: next.officers, codes: createCodeBook(next.codes), canOpen: next.can_open };
    notice = "";
    render();
  }
  const write = writer(rpc, () => Promise.all([load(), paperwork.load()]));
  const openForm = (code, ...form) => dialog.formIn(`COMMISSION // ${code}`)(...form);
  const attempt = (run) => async () => {
    say("");
    try {
      say(await run() ?? "");
    } catch (error) {
      say(error.message);
    }
  };
  const link = (label, run) => linkButton(label, `Open ${label}`, attempt(run));
  const reason = { name: "grounds", label: "Reason", type: "textarea", rows: 3, maxLength: 1000, required: true, wide: true };
  const titleField = (value = "") => ({ name: "title", label: "Title", maxLength: 120, required: true, wide: true, value });
  const summaryField = (value = "") => ({ name: "summary", label: "What happened", type: "textarea", rich: true, rows: 6, maxLength: 10000, required: true, value });
  const agentsField = (taken, options = {}) => ({ name: "agents", label: "Agents concerned", type: "checkboxes", options: personOptions(paperwork.people().filter(({ user_id: id }) => id !== getAccess().userId && !taken.includes(id))), ...options });

  async function openNew(report) {
    const paper = report && await rpc("paper_read", { p_id: report.id });
    const related = paperwork.cases();
    openForm(report ? paperCode(report.id) : "INTERNAL AFFAIRS", report ? "Open case from report" : "Open case", {
      submitLabel: "Open case", note: text("commission.internal.open"),
      fields: [
        titleField(),
        agentsField(report ? [report.subject] : [], report && { label: `Agents concerned besides ${report.subject_name ?? "the former agent reported"}` }),
        ...(report || !related.length ? [] : [{ name: "related", label: "Supporting WATCHTOWER case", type: "select", searchable: true, options: [NONE, ...toOptions(related, codedTitle)] }]),
        summaryField(paper?.answers[paper.template.fields[0].key])
      ],
      run: ({ title, agents, related: source, summary }) => write("internal_case_open", { p_title: title, p_summary: summary, p_agents: agents, p_report: report?.id ?? null, p_case: Number(source) || null }, (id) => picker.select(id))
    });
  }

  const openEdit = (item) => openForm(item.code, "Edit case", {
    submitLabel: "Save case", fields: [titleField(item.title), summaryField(item.summary)],
    run: ({ title, summary }) => write("internal_case_edit", { p_id: item.id, p_title: title, p_summary: summary, p_seen: item.updated_at })
  });

  const openAgents = (item) => openForm(item.code, "Add agents concerned", {
    submitLabel: "Add agents", note: text("commission.internal.agents"),
    fields: [agentsField(item.agents.map(({ subject }) => subject), { required: true })],
    run: ({ agents }) => write("internal_case_agents", { p_id: item.id, p_agents: agents })
  });

  const openDrop = (item, agent) => openForm(item.code, `Take ${agent.name ?? "former agent"} off the case`, {
    submitLabel: "Take off the case", note: text("commission.internal.drop"), fields: [reason],
    run: ({ grounds }) => write("internal_case_drop", { p_agent: agent.id, p_grounds: grounds })
  });

  const openLog = (item) => openForm(item.code, "Add entry", {
    submitLabel: "Add entry", again: ["text", "image"], note: text("commission.internal.entry"),
    fields: [
      { name: "kind", label: "Entry type", type: "select", options: data.codes.list("internal_entry") },
      { name: "agent", label: "Agent concerned", type: "select", options: [{ value: "", label: "The whole case" }, ...toOptions(item.agents)] },
      { name: "text", label: "Entry", type: "textarea", rich: true, rows: 6, maxLength: 10000, required: true },
      images.field()
    ],
    run: async ({ kind, agent, text: body, image }) => write("internal_case_entry", {
      p_id: item.id, p_kind: kind, p_text: body, p_agent: Number(agent) || null,
      p_image: image ? await images.upload({ kind: "internal", id: item.id, file: image }) : null
    })
  });

  const addReport = (caseId, report) => write("internal_case_report", { p_id: Number(caseId), p_report: Number(report) }, () => picker.select(Number(caseId)));
  const reportOptions = () => toOptions(data.reports, (row) => `${paperCode(row.id)} · ${row.subject_name ?? "Former agent"} · Reported by ${row.reporter ?? "—"}`);
  const joinable = () => data.cases.filter(({ may }) => may.includes("write"));
  const openJoin = (report) => openForm(paperCode(report.id), "Add to a case", {
    submitLabel: "Add to case", note: text("commission.internal.agents"),
    fields: [{ name: "case", label: "Case", type: "select", searchable: true, wide: true, options: toOptions(joinable(), codedTitle) }],
    run: ({ case: id }) => addReport(id, report.id)
  });
  const openAddReport = (item) => openForm(item.code, "Add a report", {
    submitLabel: "Add report", note: text("commission.internal.agents"),
    fields: [{ name: "report", label: "Report", type: "select", searchable: true, wide: true, options: reportOptions() }],
    run: ({ report }) => addReport(item.id, report)
  });

  const officerField = (label, barred, value, reporters = []) => ({ name: "officer", label, type: "select", required: true, value: value ?? "",
    options: [{ value: "", label: "Choose an officer" }, ...personOptions(data.officers.filter(({ user_id: id }) => !barred.includes(id))).map((option) => reporters.includes(option.value) ? { ...option, label: `${option.label} · Reported this` } : option)] });
  const assign = (item, officer, recused) => write("internal_case_assign", { p_id: item.id, p_officer: officer || null, p_recused: recused, p_seen: item.updated_at });
  const openAssign = (item) => openForm(item.code, "Officer and recusals", {
    submitLabel: "Save assignment", note: text("commission.assign"),
    fields: [
      officerField("Officer", item.barred, item.officer, item.reporters),
      { name: "recused", label: "Recused from the case", type: "checkboxes", value: item.recused, options: personOptions(paperwork.people().filter(({ user_id: id }) => !item.agents.some(({ subject }) => subject === id))) }
    ],
    run: ({ officer, recused }) => assign(item, officer, recused)
  });
  const openReviewer = (item, agent) => openForm(item.code, "Officer reconsidering the decision", {
    submitLabel: "Name officer", fields: [officerField("Officer", agent.barred, agent.reviewer)],
    run: ({ officer }) => write("internal_case_reviewer", { p_agent: agent.id, p_officer: officer })
  });

  const openClose = (item, closed) => openForm(item.code, closed ? "Close case" : "Reopen case", {
    submitLabel: closed ? "Close case" : "Reopen case", note: closed && item.open ? text("commission.close") : undefined, fields: [reason],
    run: ({ grounds }) => write("internal_case_close", { p_id: item.id, p_closed: closed, p_grounds: grounds })
  });

  function stepLine(title, detail, tone, actions) {
    return toned(compose("div", "next-step", compose("div", "stack", title, element("span", "data-label", detail)), ...actions.map(([label, run, className = ""]) => button(label, run, className))), tone);
  }

  function agentLine(item, agent) {
    const { label, next, tone, step } = stageOf(agent);
    const ctx = { parent: agent.id, label: `${agent.label} · ${item.code}` };
    const flow = NEXT_FORM[agent.stage];
    const due = agent.due && `Due ${getRelativeLabel(agent.due)} · ${getWorldDateTimeLabel(agent.due)}`;
    const reviewer = agent.reviewer_name && `Reconsidered by ${agent.reviewer_name}`;
    const forms = agent.may.includes(flow) ? paperwork.formActions(flow, ctx).map((action) => [...action, PRIMARY]) : [];
    const naming = agent.may.includes("reviewer") ? [[agent.reviewer ? "Change officer" : "Name officer", () => openReviewer(item, agent), agent.reviewer ? "" : PRIMARY]] : [];
    return compose("section", "stack",
      stepLine(element("strong", "", personnel.link(agent.subject, agent.label, agent.label)), [next ?? label, due, reviewer, agent.grounds].filter(Boolean).join(" · "), tone, [
        ...(agent.waits === "command" ? [...naming, ...forms] : [...forms, ...naming]),
        ...(agent.may.includes("review") && agent.stage !== "ASSIGN" ? paperwork.formActions("review", ctx) : []),
        ...(agent.may.includes("drop") ? [["Remove", () => openDrop(item, agent)]] : [])
      ]),
      step && phases(PROCEEDING, step));
  }

  const papersOf = (item) => paperwork.records().filter((row) => row.internal_id === item.id).sort((a, b) => a.id - b.id);
  const picks = (rows) => compose("div", "pick-list", ...rows.map((row) => paperwork.pick(row)));

  function logNote(item, entry) {
    const about = item.agents.find(({ id }) => id === entry.concerned);
    return { title: data.codes.of("internal_entry", entry.kind).label, addedAt: entry.addedAt, text: entry.text, author: entry.author ?? "Former agent", meta: about && `About ${about.label}`, visual: entry.image && images.frame(images.byId(entry.image), { label: "entry image" }) };
  }

  function documentsTab(item, papers) {
    const groups = item.agents.map((agent) => ({ agent, rows: papers.filter(({ parent_id: parent }) => parent === agent.id), register: entries(agent.subject) })).filter(({ rows, register }) => rows.length || register.length);
    return groups.length ? groups.flatMap(({ agent, rows, register }) => [
      blockHeading(agent.label),
      rows.length > 0 && picks(rows),
      ...register.map((entry) => link(`Register entry · ${getWorldDateLabel(entry.effective_at)} · ${entry.title}`, () => openEntry(entry)))
    ]) : [element("p", "form-note", "No notice, answer, findings or decision filed.")];
  }

  function showCase(item) {
    const may = (act) => item.may.includes(act);
    const papers = papersOf(item);
    const reports = papers.filter(({ workflow }) => workflow === "intake");
    const documents = papers.filter(({ parent_id: parent }) => parent);
    const stage = stageOf(item);
    const whole = item.steps.find((step) => !step.id);
    const past = element("div");
    const view = views.get(item.id) ?? views.set(item.id, { tab: "log" }).get(item.id);
    detailEl.replaceChildren(...[
      recordHead({ icon: "commission", kicker: "COMMISSION // INTERNAL AFFAIRS CASE", title: item.title, code: item.code, meta: `Opened ${getWorldDateLabel(item.opened_at)}`, mark: { label: stage.label, tone: stage.tone } }),
      whole && stepLine(element("strong", "", stage.next), whole.stage === "ASSIGN" ? "COMMISSION takes the case, or the COMMAND Chief names an officer" : "Entries and reports can still be added", stage.tone, whole.stage === "ASSIGN" ? [
        ...(may("take") ? [["Take the case", attempt(() => assign(item, getAccess().userId, item.recused)), PRIMARY]] : []),
        ...(may("assign") ? [["Assign officer", () => openAssign(item), may("take") ? "" : PRIMARY]] : [])
      ] : []),
      ...actionBar([
        ...(may("edit") ? [["Edit case", () => openEdit(item)]] : []),
        ...(may("assign") && whole?.stage !== "ASSIGN" ? [["Officer and recusals", () => openAssign(item)]] : []),
        ...(may("close") ? [["Close case", () => openClose(item, true)]] : []),
        ...(may("reopen") ? [["Reopen", () => openClose(item, false)]] : [])
      ]),
      documentSheet({
        key: "internal-case", label: "CASE FILE",
        facts: [
          { term: "Officer", description: personnel.link(item.officer, item.officer_name, item.officer_name ?? "Not assigned") },
          { term: "Reported by", description: item.reporter },
          { term: "Opened by", description: item.opener },
          { term: "Recused", description: formatList(item.recused_names) },
          { term: "Supporting case", description: item.case_id && link(caseCode(item.case_id), () => openCase(item.case_id)) },
          { term: "Referred from", description: item.agreement_id && link(agreementCode(item.agreement_id), () => openRecord(item.agreement_id, "commission", "external")) },
          { term: "Referred from", description: item.memo_id && sees("ncpd.view") && link(memoCode(item.memo_id), () => openRecord(item.memo_id, "commission", "memoranda")) },
          { term: "Closed", description: item.closed_at && [getWorldDateLabel(item.closed_at), item.closed_by].filter(Boolean).join(" · ") },
          { term: "Reason closed", description: item.grounds }
        ],
        main: [
          documentBlock({ label: "WHAT HAPPENED", title: `${item.code} account`, text: item.summary }),
          blockHeading(`AGENTS CONCERNED (${formatCount(item.agents.length)})`, may("write") && ["Add agents", () => openAgents(item)]),
          ...(item.agents.length ? item.agents.map((agent) => agentLine(item, agent)) : [element("p", "form-note", "No agent named.")]),
          fileTabs(view, [
            { id: "log", label: "Case log", count: item.entries.length, draw: () => [may("write") && compose("div", "button-row", button("Add entry", () => openLog(item))), notesList(item.entries.map((entry) => logNote(item, entry)), "No entries recorded.")] },
            { id: "documents", label: "Documents", count: documents.length, draw: () => documentsTab(item, documents) },
            { id: "reports", label: "Reports", count: reports.length, draw: () => [may("write") && data.canOpen && data.reports.length > 0 && compose("div", "button-row", button("Add a report", () => openAddReport(item))), reports.length ? picks(reports) : element("p", "form-note", "No reports on this case.")] },
            { id: "history", label: "History", draw: () => [past] }
          ])
        ]
      })
    ].filter(Boolean));
    void history("internal", item.id).then((block) => { if (block) past.append(renderBlock({ ...block, heading: "" })); });
  }

  function showReport(report) {
    const agent = [report.subject_rank, report.subject_name ?? "Former agent"].filter(Boolean).join(" ");
    const page = element("article", "stack paper-record");
    const record = paperwork.records().find(({ id }) => id === report.id);
    detailEl.replaceChildren(
      recordHead({ icon: "commission", kicker: "COMMISSION // INTERNAL AFFAIRS REPORT", title: agent, code: paperCode(report.id), meta: `Reported ${getWorldDateLabel(report.created_at)}`, mark: { label: "Awaiting a case", tone: "warning" } }),
      stepLine(element("strong", "", "Open a case or add it to one"), `Reported by ${report.reporter ?? "—"}`, "warning", data.canOpen ? [
        ["Open case", attempt(() => openNew(report)), PRIMARY],
        ...(joinable().length ? [["Add to a case", () => openJoin(report)]] : [])
      ] : []),
      page
    );
    if (record) void paperwork.display(record, page, false);
    else page.append(element("p", "form-note", paperwork.notice() || "This report is not available."));
  }

  function show(row) {
    detailEl.replaceChildren();
    detailEl.hidden = !row;
    if (!row || rootEl.closest("[hidden]")) return;
    (row.agents ? showCase : showReport)(row);
  }

  function render() {
    const access = getAccess();
    const matches = textMatcher(searchEl.value);
    const view = VIEWS[Number(viewEl.value)];
    const { cases, reports } = data;
    const shown = cases.filter((item) => view.match(item, access.userId) && matches(internalSearch(item)));
    const open = cases.filter((item) => item.open);
    const steps = open.flatMap((item) => item.steps);
    const mine = (item) => awaits(item, access);
    countStrip([["Open cases", open.length], ["Reports awaiting a case", reports.length], ["Awaiting an officer", steps.filter(({ waits }) => waits === "command").length], ["Overdue", steps.filter(({ due }) => due && Date.parse(due) < Date.now()).length]], part(rootEl, "stats"));
    actionsEl.replaceChildren(...actionBar(paperwork.formActions("intake").map(([, start]) => ["File a report", start])));
    addEl.hidden = !data.canOpen;
    const groups = [
      ["Reports awaiting a case", ["0", "3"].includes(viewEl.value) ? reports.filter((row) => matches([paperCode(row.id), row.subject_name, row.reporter])) : []],
      ["Action required", shown.filter((item) => item.open && mine(item))],
      ["In progress", shown.filter((item) => item.open && !mine(item))],
      ["Decided", shown.filter(({ stage }) => stage === "FINAL")],
      ["Closed without a decision", shown.filter(({ stage }) => stage === "CLOSED")]
    ].map(([label, rows]) => ({ label, rows })).filter(({ rows }) => rows.length);
    picker.drawList(part(rootEl, "list"), {
      groups,
      entry: (row) => {
        if (!row.agents) return codedPick({ title: row.subject_name ?? "Former agent", code: paperCode(row.id), detail: `${getWorldDateLabel(row.created_at)} · ${row.reporter ?? "—"}`, tone: "warning" });
        const late = row.due && Date.parse(row.due) < Date.now();
        return codedPick({ title: row.title, code: row.code, detail: [stageOf(row).label, row.due && `Due ${getRelativeLabel(row.due)}`].filter(Boolean).join(" · "), tone: late ? "danger" : mine(row) ? "warning" : undefined });
      },
      emptyText: noneShown("cases", cases.length + reports.length, notice)
    });
  }

  keepRecord(rootEl, picker, (key) => {
    searchEl.value = "";
    viewEl.value = String(VIEWS.length - 1);
    say("");
    picker.select(key);
  });
  setOptions(viewEl, VIEWS.map(({ label }, index) => ({ label, value: String(index) })));
  viewEl.addEventListener("input", render);
  searchEl.addEventListener("input", render);
  addEl.addEventListener("click", attempt(() => openNew()));
  paperwork.listen(() => { if (!notice && !rootEl.closest("[hidden]")) load().catch((error) => say(error.message)); });

  return {
    load, render,
    rows: () => data.cases,
    reports: () => data.reports,
    pending: () => notice === LOADING ? undefined : (data.canOpen ? data.reports.length : 0) + data.cases.filter((item) => awaits(item, getAccess())).length,
    reset() {
      loadId++;
      data = EMPTY;
      notice = LOADING;
      views.clear();
      viewEl.value = "0";
      searchEl.value = "";
      say("");
      picker.select(null);
      render();
    }
  };
}
