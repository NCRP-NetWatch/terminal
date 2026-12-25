import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { awaits, proceedingOf, stageOf } from "../../rules/conduct.js";
import { NONE, codedTitle, formatCount, personOptions, toOptions } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { REASON_NOTE } from "../../ui/forms.js";
import { actionBar, blockHeading, codedPick, compose, element, linkButton, phases, recordHead, stepLine } from "../../ui/dom.js";

const PRIMARY = "button-primary";
const NEXT_FORM = { NOTICE: "notice", DECIDE: "decision", RECONSIDER: "decision" };
const UNLED = "ASSIGN";

export function createConduct({ rpc, paperwork, getAccess, can, sees, text, personnel, entries, openEntry }) {
  let form;
  let reports = [];
  let officers = [];

  const reason = { name: "grounds", label: "Reason", type: "textarea", rows: 3, maxLength: 1000, required: true, wide: true };
  const attempt = (run) => async () => {
    form.say("");
    try {
      form.say(await run() ?? "");
    } catch (error) {
      form.say(error.message);
    }
  };
  const agentsField = (taken, options) => ({ name: "concerned", label: "Agents concerned", type: "checkboxes", options: personOptions(paperwork.people().filter(({ user_id: id }) => id !== getAccess().userId && !taken.includes(id))), ...options });
  const officerField = (label, barred, value, reporters = []) => ({ name: "officer", label, type: "select", required: true, value: value ?? "",
    options: [{ value: "", label: "Choose an officer" }, ...personOptions(officers.filter(({ user_id: id }) => !barred.includes(id))).map((option) => reporters.includes(option.value) ? { ...option, label: `${option.label} · Reported this` } : option)] });

  const openAgents = (item) => form.openForm(item.code, "Add agents concerned", {
    submitLabel: "Add agents", note: text("commission.cases.agents"),
    fields: [agentsField(item.concerned.map(({ subject }) => subject), { required: true })],
    run: ({ concerned }) => form.write("case_agents", { p_id: item.id, p_agents: concerned })
  });

  const openDrop = (item, agent) => form.openForm(item.code, `Take ${agent.name ?? "former agent"} off the case`, {
    submitLabel: "Take off the case", note: text("commission.cases.drop"), fields: [reason],
    run: ({ grounds }) => form.write("case_agent_drop", { p_agent: agent.id, p_grounds: grounds })
  });

  const openReviewer = (item, agent) => form.openForm(item.code, "Officer reconsidering the decision", {
    submitLabel: "Name officer", fields: [officerField("Officer", agent.barred, agent.reviewer)],
    run: ({ officer }) => form.write("case_agent_reviewer", { p_agent: agent.id, p_officer: officer })
  });

  const recusedOf = (item) => item.recused.map(({ user_id: id }) => id);
  const assign = (item, lead, recused, why = null) => form.write("case_assign", { p_id: item.id, p_lead: lead || null, p_recused: recused, p_seen: item.updated_at, p_reason: why });
  const openAssign = (item) => form.openForm(item.code, "Lead and recusals", {
    submitLabel: "Save assignment", note: text("commission.cases.assign"),
    fields: [
      officerField("Case lead", item.barred, item.lead, item.reporters),
      { name: "recused", label: "Recused from the case", type: "checkboxes", value: recusedOf(item), options: personOptions(paperwork.people().filter(({ user_id: id }) => !item.concerned.some(({ subject }) => subject === id))) },
      ...(item.lead ? [REASON_NOTE] : [])
    ],
    run: ({ officer, recused, reason: why }) => assign(item, officer, recused, why)
  });

  const addReport = (item, report) => form.write("case_report", { p_id: item.id, p_report: Number(report) }, () => form.select(item.id));
  const joinable = () => form.all().filter(({ may }) => may.includes("report"));
  const openJoin = (report) => form.openForm(paperCode(report.id), "Add to a case", {
    submitLabel: "Add to case", note: text("commission.cases.agents"),
    fields: [{ name: "case", label: "Case", type: "select", searchable: true, wide: true, options: toOptions(joinable(), codedTitle) }],
    run: ({ case: id }) => addReport(joinable().find((item) => item.id === Number(id)), report.id)
  });
  const openAddReport = (item) => form.openForm(item.code, "Add a report", {
    submitLabel: "Add report", note: text("commission.cases.agents"),
    fields: [{ name: "report", label: "Report", type: "select", searchable: true, wide: true, options: toOptions(reports, (row) => `${paperCode(row.id)} · ${row.subject_name ?? "Former agent"} · Reported by ${row.reporter ?? "—"}`) }],
    run: ({ report }) => addReport(item, report)
  });
  async function openFrom(report) {
    const paper = await rpc("paper_read", { p_id: report.id });
    form.openCaseForm(null, { heading: "Open case from report", body: paper.answers[paper.template.fields[0].key], report, args: { p_report: report.id } });
  }

  function agentLine(item, agent) {
    const { label, next, by, tone, step } = stageOf(agent);
    const ctx = { parent: agent.id, label: `${agent.label} · ${item.code}` };
    const flow = NEXT_FORM[agent.stage];
    const due = agent.due && `${by} ${getRelativeLabel(agent.due)} · ${getWorldDateTimeLabel(agent.due)}`;
    const reviewer = agent.reviewer_name && `Reconsidered by ${agent.reviewer_name}`;
    const forms = agent.may.includes(flow) ? paperwork.formActions(flow, ctx).map((action) => [...action, PRIMARY]) : [];
    const naming = agent.may.includes("reviewer") ? [[agent.reviewer ? "Change officer" : "Name officer", () => openReviewer(item, agent), agent.reviewer ? "" : PRIMARY]] : [];
    return compose("section", "stack",
      stepLine(element("strong", "", personnel.link(agent.subject, agent.label, agent.label)), [label, next, due, reviewer, agent.grounds].filter(Boolean).join(" · "), tone, [
        ...(agent.waits === "command" ? [...naming, ...forms] : [...forms, ...naming]),
        ...(agent.may.includes("review") && agent.stage !== UNLED ? paperwork.formActions("review", ctx) : []),
        ...(agent.may.includes("drop") ? [["Remove", () => openDrop(item, agent)]] : [])
      ]),
      step && phases(proceedingOf(agent), step));
  }

  const papersOf = (item) => paperwork.records().filter((row) => row.internal_id === item.id).sort((a, b) => a.id - b.id);
  const picks = (rows) => compose("div", "pick-list", ...rows.map((row) => paperwork.pick(row)));

  function documentsTab(item, papers) {
    const groups = item.concerned.map((agent) => ({ agent, rows: papers.filter(({ parent_id: parent }) => parent === agent.id), register: entries(agent.subject) })).filter(({ rows, register }) => rows.length || register.length);
    return groups.length ? groups.flatMap(({ agent, rows, register }) => [
      blockHeading(agent.label),
      rows.length > 0 && picks(rows),
      ...register.map((entry) => {
        const label = `Register entry · ${getWorldDateLabel(entry.effective_at)} · ${entry.title}`;
        return linkButton(label, `Open ${label}`, () => openEntry(entry));
      })
    ]) : [element("p", "form-note", "No notice, answer, findings or decision filed.")];
  }

  function drawReport(report) {
    const agent = [report.subject_rank, report.subject_name ?? "Former agent"].filter(Boolean).join(" ");
    const page = element("article", "stack paper-record");
    const record = paperwork.records().find(({ id }) => id === report.id);
    const detailEl = form.detailEl;
    detailEl.replaceChildren(
      recordHead({ icon: "commission", kicker: "COMMISSION // REPORT", title: agent, code: paperCode(report.id), meta: `Reported ${getWorldDateLabel(report.created_at)}`, mark: { label: "Awaiting a case", tone: "warning" } }),
      stepLine(element("strong", "", "Open a case or add it to one"), `Reported by ${report.reporter ?? "—"}`, "warning", can("affairs.internal") ? [
        ["Open case", attempt(() => openFrom(report)), PRIMARY],
        ...(joinable().length ? [["Add to a case", () => openJoin(report)]] : [])
      ] : []),
      page
    );
    if (record) void paperwork.display(record, page, false);
    else page.append(element("p", "form-note", paperwork.notice() || "This report is not available."));
  }

  return {
    connect(tools) { form = tools; },
    setData(data) {
      reports = data?.reports ?? [];
      officers = data?.officers ?? [];
    },
    file: () => paperwork.formActions("intake")[0]?.[1](),
    awaits: (item) => awaits(item, getAccess()),
    inbox: {
      label: "Reports awaiting a case",
      codeOf: (report) => paperCode(report.id),
      rows: () => sees("affairs.internal") ? reports : null,
      search: (report) => [paperCode(report.id), report.subject_name, report.reporter],
      entry: (report) => codedPick({ title: report.subject_name ?? "Former agent", code: paperCode(report.id), detail: `${getWorldDateLabel(report.created_at)} · ${report.reporter ?? "—"}`, tone: "warning" }),
      draw: drawReport
    },
    fields: ({ report }) => {
      const related = paperwork.cases();
      return [
        agentsField(report ? [report.subject] : [], report && { label: `Agents concerned besides ${report.subject_name ?? "the former agent reported"}` }),
        ...(report || !related.length ? [] : [{ name: "related", label: "Supporting case", type: "select", searchable: true, options: [NONE, ...toOptions(related, codedTitle)] }])
      ];
    },
    args: ({ concerned, related }) => ({ p_agents: concerned, p_linked: Number(related) || null }),
    next(item, closing) {
      const [step] = item.steps;
      if (step?.stage === "CLOSE") return [stepLine(element("strong", "", stageOf(step).next), `${stageOf(step).reason}. The COMMAND Chief or the case lead closes the case (SOP F.1.3)`, stageOf(step).tone, closing.map((action) => [...action, PRIMARY]))];
      if (step?.stage !== UNLED) return [];
      const takes = item.may.includes("take");
      return [stepLine(element("strong", "", stageOf(step).next), "An agent of COMMISSION takes the case, or the COMMAND Chief names the lead", stageOf(step).tone, [
        ...(takes ? [["Take the case", attempt(() => assign(item, getAccess().userId, recusedOf(item))), PRIMARY]] : []),
        ...(item.may.includes("assign") ? [["Assign lead", () => openAssign(item), takes ? "" : PRIMARY]] : [])
      ])];
    },
    actions: (item) => item.may.includes("assign") && item.steps[0]?.stage !== UNLED ? [["Lead and recusals", () => openAssign(item)]] : [],
    facts: (item) => item.recused.length ? [{ term: "Recused", description: personnel.links(item.recused) }] : [],
    blocks: (item) => item.concerned.length || item.may.includes("agents") ? [
      blockHeading(`AGENTS CONCERNED (${formatCount(item.concerned.length)})`, item.may.includes("agents") && ["Add agents", () => openAgents(item)]),
      ...(item.concerned.length ? item.concerned.map((agent) => agentLine(item, agent)) : [element("p", "form-note", "No agent named. Name an agent only where the case concerns their conduct (SOP F.1.3).")])
    ] : [],
    tabs(item) {
      const papers = papersOf(item);
      const filed = papers.filter(({ workflow }) => workflow === "intake");
      const documents = papers.filter(({ parent_id: parent }) => parent);
      return [
        ...(item.concerned.length ? [{ id: "documents", label: "Documents", count: documents.length, draw: () => documentsTab(item, documents) }] : []),
        { id: "reports", label: "Reports", count: filed.length, draw: () => [
          ...(item.may.includes("report") && reports.length ? actionBar([["Add a report", () => openAddReport(item)]]) : []),
          filed.length ? picks(filed) : element("p", "form-note", "No reports on this case.")
        ] }
      ];
    }
  };
}
