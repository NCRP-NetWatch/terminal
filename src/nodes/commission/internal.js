import { writer } from "../../db.js";
import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { matterCode, awaits, isOpen, PROCEEDING, seatOf, stageOf } from "../../rules/commission.js";
import { agreementCode } from "../../rules/agreements.js";
import { caseCode, memoCode } from "../../rules/cases.js";
import { formatList, noneShown, personOptions, textMatcher } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { renderBlock } from "../../ui/dialog.js";
import { actionBar, blockHeading, button, codedPick, compose, countStrip, element, linkButton, part, phases, readout, recordHead, statusLine } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { createPicker } from "../../ui/navigation.js";
import { facing } from "./facing.js";

const LOADING = "Loading matters…";
const FILES = [["intake", "REPORT"], ["notice", "NOTICE"], ["answer", "ANSWER"], ["review", "FINDINGS"], ["decision", "DECISION"], ["appeal", "REQUEST FOR RECONSIDERATION"]];
const NEXT_FORM = { NOTICE: "notice", DECIDE: "decision", RECONSIDER: "decision" };
const VIEWS = [
  { label: "Open matters", match: isOpen },
  { label: "Assigned to me", match: (matter, userId) => isOpen(matter) && seatOf(matter).id === userId },
  { label: "Decided or closed", match: (matter) => !isOpen(matter) },
  { label: "All matters", match: () => true }
];

export function createInternal({ rootEl, dialog, rpc, history, paperwork, getAccess, can, sees, text, openCase, openRecord, personnel, entries, openEntry }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const detailEl = part(rootEl, "detail");
  const actionsEl = part(rootEl, "actions");
  const picker = createPicker({ keyOf: (matter) => matter.id, onPick: show });
  let matters = [];
  let officers = [];
  let notice = LOADING;
  let loadId = 0;
  let selected;

  const readable = () => sees("affairs.internal") || can("affairs.officer");
  async function load() {
    if (!readable()) return;
    const id = ++loadId;
    const data = await rpc("commission_matters");
    if (id !== loadId) return;
    ({ matters, officers } = data);
    notice = "";
    render();
  }
  const write = writer(rpc, () => Promise.all([load(), paperwork.load()]));
  const openForm = (matter) => dialog.formIn(`COMMISSION // ${matterCode(matter.id)}`);

  function openAssign(matter) {
    const seat = seatOf(matter);
    const eligible = officers.filter((person) => !matter.barred.includes(person.user_id));
    const people = paperwork.people().filter((person) => person.user_id !== matter.subject);
    openForm(matter)("Officer and recusals", {
      submitLabel: "Save assignment", note: text("commission.assign"),
      fields: [
        { name: "officer", label: matter.appealed_at ? "Officer reconsidering the decision" : "Officer", type: "select", required: true, value: seat.id ?? "", options: [{ value: "", label: "Choose an officer" }, ...personOptions(eligible).map((option) => option.value === matter.reporter_id ? { ...option, label: `${option.label} · Reported this matter` } : option)] },
        { name: "recused", label: "Recused from the matter", type: "checkboxes", value: matter.recused, options: personOptions(people) }
      ],
      run: ({ officer, recused }) => write("commission_matter_assign", { p_id: matter.id, p_officer: officer || null, p_recused: recused, p_seen: matter.updated_at })
    });
  }

  const openClose = (matter, closed) => openForm(matter)(closed ? "Close without a decision" : "Reopen the matter", {
    submitLabel: closed ? "Close matter" : "Reopen matter", note: closed ? text("commission.close") : undefined,
    fields: [{ name: "grounds", label: "Reason", type: "textarea", rows: 3, maxLength: 1000, required: true, wide: true }],
    run: ({ grounds }) => write("commission_matter_close", { p_id: matter.id, p_closed: closed, p_grounds: grounds })
  });

  const take = (matter) => write("commission_matter_assign", { p_id: matter.id, p_officer: getAccess().userId, p_recused: matter.recused, p_seen: matter.updated_at });

  function nextStep(matter, ctx, attempt) {
    const { next, label, tone } = stageOf(matter);
    const forms = matter.may.includes(NEXT_FORM[matter.stage]) ? paperwork.formActions(NEXT_FORM[matter.stage], ctx) : [];
    const assigning = matter.waits !== "command" ? [] : [
      ...(matter.may.includes("take") ? [["Take the matter", attempt(() => take(matter))]] : []),
      ...(matter.may.includes("assign") ? [["Assign officer", () => openAssign(matter)]] : [])
    ];
    const due = matter.due && `${getRelativeLabel(matter.due)} · ${getWorldDateTimeLabel(matter.due)}`;
    const line = compose("div", "next-step", compose("div", "stack", element("strong", "", next ?? label), element("span", "data-label", due ? `Due ${due}` : matter.closed_at ? `${getWorldDateLabel(matter.closed_at)} · ${matter.closed_by ?? "—"}` : "No deadline")), ...[...assigning, ...forms].map(([title, open]) => button(title, open, "button-primary")));
    if (tone) line.dataset.tone = tone;
    return line;
  }

  function show(matter) {
    detailEl.replaceChildren();
    detailEl.hidden = !matter;
    if (!matter || rootEl.closest("[hidden]")) return;
    const code = matterCode(matter.id);
    const agent = [matter.subject_rank, matter.subject_name].filter(Boolean).join(" ");
    const ctx = { parent: matter.id, label: `${agent} · ${code}` };
    const stage = stageOf(matter);
    const records = paperwork.records().filter((row) => row.id === matter.id || row.parent_id === matter.id).sort((a, b) => a.id - b.id);
    const message = statusLine();
    const attempt = (run) => () => void Promise.resolve(run()).catch((error) => { message.textContent = error.message; });
    const link = (label, run) => linkButton(label, `Open ${label}`, attempt(run));
    const seat = seatOf(matter);
    const index = element("div", "stack review-index");
    const page = element("article", "stack paper-record");
    const picks = new Map();
    const select = (record) => {
      selected = record.id;
      for (const [id, pick] of picks) pick.setAttribute("aria-pressed", String(id === selected));
      void paperwork.display(record, page, false);
    };

    index.append(readout([
      { term: "Reported by", description: matter.reporter },
      { term: "Reported", description: getWorldDateLabel(matter.reported_at) },
      ...(matter.reviewer_name ? [{ term: "First officer", description: matter.officer_name }] : []),
      ...(matter.recused_names.length ? [{ term: "Recused", description: formatList(matter.recused_names) }] : []),
      ...(matter.case_id ? [{ term: "Supporting case", description: link(caseCode(matter.case_id), () => openCase(matter.case_id)) }] : []),
      ...(matter.agreement_id ? [{ term: "Referred from", description: link(agreementCode(matter.agreement_id), () => openRecord("external", matter.agreement_id)) }] : []),
      ...(matter.memo_id && sees("ncpd.view") ? [{ term: "Referred from", description: link(memoCode(matter.memo_id), () => openRecord("memoranda", matter.memo_id)) }] : []),
      ...(matter.grounds ? [{ term: "Reason closed", description: matter.grounds }] : [])
    ], "readout readout-stack"));
    for (const [flow, label] of FILES) {
      const rows = records.filter((row) => row.workflow === flow);
      const forms = flow === "review" && matter.may.includes("review") ? paperwork.formActions("review", ctx) : [];
      if (!rows.length && !forms.length) continue;
      index.append(blockHeading(label, ...forms));
      for (const record of rows) {
        const pick = codedPick({ title: record.title, code: paperCode(record.id), detail: `${record.author.name} · ${getWorldDateLabel(record.created_at)}` });
        pick.addEventListener("click", () => select(record));
        picks.set(record.id, pick);
        index.append(pick);
      }
    }
    const register = entries(matter.subject);
    if (register.length) index.append(blockHeading("AGENT’S REGISTER ENTRIES"), ...register.map((entry) => {
      const title = `${getWorldDateLabel(entry.effective_at)} · ${entry.title}`;
      return linkButton(title, `Open register entry ${title}`, () => openEntry(entry));
    }));

    detailEl.append(
      recordHead({ icon: "commission", kicker: "NETWATCH // COMMISSION // INTERNAL AFFAIRS", title: agent || "Former agent", code, meta: `Reported ${getWorldDateLabel(matter.reported_at)}`, mark: { label: stage.label, tone: stage.tone } }),
      facing({ role: matter.appealed_at ? "Officer reconsidering" : "Officer", name: personnel.link(seat.id, seat.name, seat.name ?? "Not assigned"), detail: seat.id ? undefined : matter.appealed_at ? "The COMMAND Chief or the SAC names one" : "COMMISSION takes the matter, or the COMMAND Chief names an officer" }, { role: "Agent concerned", name: agent || "Former agent", detail: matter.answered_at ? `Answered ${getWorldDateLabel(matter.answered_at)}` : matter.notified_at ? `Notified ${getWorldDateLabel(matter.notified_at)}` : "Not yet notified" }),
      ...(stage.step ? [phases(PROCEEDING, stage.step)] : []),
      nextStep(matter, ctx, attempt),
      ...actionBar([
        ...(matter.may.includes("assign") && matter.waits !== "command" ? [["Officer and recusals", () => openAssign(matter)]] : []),
        ...(personnel.canOpen(matter.subject) ? [["Open personnel file", () => personnel.open(matter.subject)]] : []),
        ...(matter.may.includes("close") ? [["Close without a decision", () => openClose(matter, true)]] : []),
        ...(matter.may.includes("reopen") ? [["Reopen", () => openClose(matter, false)]] : [])
      ]),
      message,
      compose("div", "review-file", index, page)
    );
    const first = records.find((row) => row.id === selected) ?? records.at(-1);
    if (first) select(first);
    else page.append(element("p", "form-note", paperwork.notice() || "The documents of this matter are not available."));
    void history("matter", matter.id).then((block) => { if (block && index.isConnected) index.append(renderBlock(block)); });
  }

  function render() {
    const { userId } = getAccess();
    const matches = textMatcher(searchEl.value);
    const view = VIEWS[Number(viewEl.value)];
    const shown = matters.filter((matter) => view.match(matter, userId) && matches([matterCode(matter.id), matter.subject_name, matter.reporter, seatOf(matter).name, stageOf(matter).label]));
    const open = matters.filter(isOpen);
    const mine = (matter) => awaits(matter, getAccess());
    countStrip([["Open", open.length], ["Awaiting an officer", open.filter(({ waits }) => waits === "command").length], ["With the agent", open.filter(({ waits }) => waits === "agent").length], ["Overdue", open.filter(({ due }) => due && Date.parse(due) < Date.now()).length]], part(rootEl, "stats"));
    actionsEl.replaceChildren(...actionBar(paperwork.formActions("intake").map(([, start]) => ["File a report", start])));
    const groups = [["Action required", mine], ["In progress", (matter) => isOpen(matter) && !mine(matter)], ["Decided", ({ stage }) => stage === "FINAL"], ["Closed without a decision", ({ stage }) => stage === "CLOSED"]]
      .map(([label, keep]) => ({ label, rows: shown.filter(keep) })).filter(({ rows }) => rows.length);
    picker.drawList(part(rootEl, "list"), {
      groups,
      entry: (matter) => {
        const late = isOpen(matter) && matter.due && Date.parse(matter.due) < Date.now();
        return codedPick({ title: matter.subject_name ?? "Former agent", code: matterCode(matter.id), detail: [stageOf(matter).label, isOpen(matter) && matter.due && `Due ${getRelativeLabel(matter.due)}`].filter(Boolean).join(" · "), tone: late ? "danger" : mine(matter) ? "warning" : undefined });
      },
      emptyText: noneShown("matters", matters.length, notice)
    });
  }

  setOptions(viewEl, VIEWS.map(({ label }, index) => ({ label, value: String(index) })));
  viewEl.addEventListener("input", render);
  searchEl.addEventListener("input", render);
  paperwork.listen(() => { if (!rootEl.closest("[hidden]")) render(); });

  return {
    load, render,
    rows: () => matters,
    pending: () => notice === LOADING ? undefined : matters.filter((matter) => awaits(matter, getAccess())).length,
    reveal(id, documentId) {
      searchEl.value = "";
      viewEl.value = String(VIEWS.length - 1);
      picker.select(id);
      selected = documentId;
      render();
    },
    reset() {
      loadId++;
      matters = [];
      officers = [];
      notice = LOADING;
      selected = undefined;
      viewEl.value = "0";
      searchEl.value = "";
      picker.select(null);
      render();
    }
  };
}
