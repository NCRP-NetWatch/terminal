import { actionBar, blockHeading as heading, button, codedPick, compose, countStrip, element, kickerOf, linkButton, part, recordHead, tag } from "../../ui/dom.js";
import { documentBlock, documentSheet, passage } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { historyBlock, notesList } from "../../ui/dialog.js";
import { setOptions } from "../../ui/fields.js";
import { removalForm } from "../../ui/forms.js";
import { byDay, fromWorldInputKeeping, getWorldDateLabel, getWorldDateTimeLabel, getWorldTimeLabel, toWorldInput } from "../../rules/dates.js";
import { agentLabel, choices, codedTitle, noneShown, plural, textMatcher } from "../../rules/format.js";
import { ARREST, noteField, traceBody, traceText } from "../../rules/watchtower.js";
import { CASE_STATUS } from "../../rules/cases.js";
import { ACTIVE, MISSION_ENDS, sanctionReason } from "../../rules/bridewell.js";
import { caseLinkButton, fillBlank, idOrNull, missionNote, placeOf } from "./field.js";

const VIEWS = choices([["", "All arrests"], ["unreported", "No report"], ["reported", "Reported"]]);
const VIEW_TEST = { "": () => true, unreported: (arrest) => !arrest.report, reported: (arrest) => Boolean(arrest.report) };

export function createArrestReports({ rootEl, dialog, can, write, wt, data, raw, codeOf, options, caseOptions, missionOptions, agentOptions, caseLink, openCase, goTo, submitEvidence, personnel }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (arrest) => arrest.key, nameOf: (arrest) => arrest.report ? arrest.code : `Arrest of ${nameOf(arrest)}`, onPick: renderArrest });
  const traceOf = (arrest) => arrest.target?.traceNotes.find((note) => note.addedAt === arrest.trace_at);
  const nameOf = (arrest) => arrest.target?.name ?? "Target not loaded";
  const prisonTime = (arrest) => arrest.minutes ? plural(arrest.minutes, "minute") : "—";
  const markOf = (arrest) => arrest.report ? { label: "Report filed", tone: "case" } : { label: "Trace only", tone: "neutral" };

  const canFile = () => can("bridewell.view") && !can("oversight");

  function openReport(arrest) {
    const { report } = arrest;
    const wanted = data().wanted.find((entry) => entry.target_id === arrest.target_id && entry.status === ACTIVE);
    const mission = report ? null : data().missions.find((entry) => entry.target_ids.includes(arrest.target_id) && !MISSION_ENDS.includes(entry.status));
    const recorder = traceOf(arrest)?.by;
    const open = wt().cases().filter((item) => item.status === CASE_STATUS.OPEN);
    const named = open.filter((item) => item.subjects.some((subject) => subject.target_id === arrest.target_id));
    const caseId = report ? report.case_id : [mission?.case_id, wanted?.case_id, named.length === 1 && named[0].id].find((id) => open.some((item) => item.id === id));
    let followed = String(report?.mission_id ?? "");
    openForm(`${report ? arrest.code : "File arrest report"} · ${nameOf(arrest)}`, {
      submitLabel: report ? "Save report" : "File report",
      note: `Arrest recorded ${getWorldDateLabel(arrest.trace_at)} by ${agentLabel(arrest.author)}${arrest.minutes ? ` for ${plural(arrest.minutes, "minute")}` : ""}. The report states the officers present, the force used, what was seized and what happened in order (SOP D.5.4).`,
      fields: [
        { name: "occurred", label: "Arrest made (Pacific)", type: "datetime-local", value: toWorldInput(report?.occurred_at ?? arrest.trace_at) },
        { name: "force", label: "Force used", type: "select", value: report?.force, options: options("force", report?.force) },
        { name: "district", label: "District", value: report?.district ?? "", maxLength: 80, list: "watchtowerDistrictSuggestions" },
        { name: "location", label: "Location", value: report?.location ?? "", maxLength: 160 },
        { name: "mission", label: "Mission", type: "select", value: String(report?.mission_id ?? mission?.id ?? ""), options: missionOptions() },
        { name: "case", label: "Case", type: "select", value: String(caseId ?? ""), options: caseOptions() },
        { name: "officers", label: "Arresting agents", type: "checkboxes", value: report?.officers.map(({ user_id: id }) => id) ?? [recorder], options: agentOptions() },
        noteField("Seized: shards, cyberware, weapons, eddies", { name: "seized", value: report?.seized ?? "" }),
        ...(wanted ? [{ name: "apprehend", label: `${wanted.code} is on Most Wanted`, type: "checkboxes", value: ["yes"], options: [{ value: "yes", label: "Take them off the list as apprehended" }] }] : []),
        documentField("narrative", "Narrative: approach, contact, custody", { value: report?.narrative ?? sanctionReason(arrest.text), required: true })
      ],
      onChange({ mission: id }, form) {
        if (id === followed) return;
        followed = id;
        const chosen = data().missions.find((entry) => entry.id === Number(id));
        if (chosen) fillBlank(form, { district: chosen.district, location: chosen.location, case: chosen.case_id });
      },
      run: (values) => write("bridewell_arrest_save", {
        p_id: report?.id ?? null, p_target: arrest.target_id, p_trace_at: arrest.trace_at, p_occurred: fromWorldInputKeeping(values.occurred, report?.occurred_at ?? arrest.trace_at), p_district: values.district, p_location: values.location,
        p_officers: values.officers, p_force: values.force, p_seized: values.seized, p_narrative: values.narrative, p_mission: idOrNull(values.mission), p_case: idOrNull(values.case),
        p_apprehend: Boolean(values.apprehend?.length), p_seen: report?.updated_at ?? null
      }, () => picker.select(arrest.key))
    });
  }

  const openRemove = (arrest) => openForm(`${arrest.code} · ${nameOf(arrest)}`, removalForm("report", "Arrest Reports", () => write("bridewell_arrest_remove", { p_id: arrest.report.id, p_seen: arrest.report.updated_at })));

  function renderArrest(arrest) {
    detailEl.hidden = !arrest;
    if (!arrest) return;
    const { report, target } = arrest;
    const trace = traceOf(arrest);
    const item = report?.case_id && caseLink(report.case_id);
    const status = target && wt().getStatuses().get(target.status);
    const reason = sanctionReason(arrest.text);
    detailEl.replaceChildren(
      recordHead({ icon: "bridewell", kicker: "BRIDEWELL // ARREST REPORT", title: nameOf(arrest), code: report && arrest.code, meta: getWorldDateLabel(arrest.trace_at), mark: markOf(arrest) }),
      ...actionBar([...(target ? [["Open target file", () => wt().openTarget(target)]] : []), ...(!report && canFile() ? [["File report", () => openReport(arrest)]] : []), ...(target && canFile() ? submitEvidence({ case: report?.case_id, source: target.name, seized: report?.occurred_at ?? arrest.trace_at }) : []), ...(report?.can_edit ? [["Edit report", () => openReport(arrest)], ["Remove report", () => openRemove(arrest)]] : [])]),
      documentSheet({
        key: "arrest-record",
        label: "RECORD",
        facts: [
          { term: "Status", description: target ? tag({ label: target.status, tone: status?.tone ?? "neutral" }) : "—" },
          { term: "Prison time", description: prisonTime(arrest) },
          { term: "Times traced", description: String(target?.traces ?? "—") },
          { term: "Arrest made", description: getWorldDateTimeLabel(report?.occurred_at ?? arrest.trace_at) },
          ...(report ? [{ term: "Where", description: placeOf(report) }, { term: "Force used", description: tag(codeOf("force", report.force)) }] : []),
          ...(report ? [{ term: "Arresting agents", description: personnel.links(report.officers) }] : []),
          ...(arrest.mission ? [{ term: "Mission", description: linkButton(codedTitle(arrest.mission), `Open ${arrest.mission.code}`, () => goTo("missions", arrest.mission.id)) }] : []),
          ...(item ? [{ term: "Case", description: caseLinkButton(item, openCase) }] : []),
          { term: "Recorded by", description: agentLabel(arrest.author) },
          ...(report ? [{ term: "Report filed by", description: agentLabel(report.filer_name) }] : [])
        ],
        more: [
          ...(report ? passage("SEIZED", report.seized || "Nothing recorded.") : [])
        ],
        main: [report ? documentBlock({ label: "NARRATIVE", title: `${arrest.code} narrative`, text: report.narrative }) : compose("div", "callout", element("p", "", "The trace is the record of this arrest."), canFile() && button("File report", () => openReport(arrest), "button-primary"))],
        side: [
          ...passage("TRACE", trace ? traceBody(trace) : "—"),
          ...(reason && reason !== traceText(trace ?? { text: "" }) ? passage("SANCTION", reason) : []),
          ...(arrest.mission ? [heading("MISSION"), notesList([missionNote(arrest.mission, goTo)], "")] : []),
          report && historyBlock("REPORT HISTORY", report.notes ?? [])
        ]
      })
    );
  }

  const arrestEntry = (arrest) => codedPick({ title: nameOf(arrest), detail: `${getWorldTimeLabel(arrest.trace_at)} · ${prisonTime(arrest)}`, code: arrest.report ? arrest.code : "—", tone: arrest.report ? "case" : "neutral" });

  function render() {
    const all = data().arrests;
    const matches = textMatcher(searchEl.value);
    const shown = all.filter((arrest) => VIEW_TEST[viewEl.value](arrest) && matches([arrest.code, nameOf(arrest), arrest.text, arrest.author, arrest.report?.narrative, arrest.report?.seized, arrest.report?.location, arrest.report?.district, ...(arrest.report?.officers ?? []).map(({ agent_name: name }) => name)]));
    countStrip([["Arrests", all.length], ["Reported", all.filter((arrest) => arrest.report).length], ["Charged arrests", raw().charge_counts.ARREST ?? 0]], part(rootEl, "stats"));
    picker.drawList(listEl, {
      groups: byDay(shown, (arrest) => arrest.trace_at),
      entry: arrestEntry,
      emptyText: noneShown("arrests", all.length, "")
    });
  }

  keepRecord(rootEl, picker, (key) => {
    searchEl.value = "";
    viewEl.value = "";
    picker.select(key);
  });

  setOptions(viewEl, VIEWS);
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);

  const actionsFor = (results) => canFile() ? data().arrests.filter((arrest) => !arrest.report && results.some(({ targetId, sanction }) => sanction === ARREST && targetId === arrest.target_id)).filter((arrest, index, rows) => rows.findIndex((other) => other.target_id === arrest.target_id) === index).map((arrest) => [`File arrest report · ${nameOf(arrest)}`, () => openReport(arrest)]) : [];

  return { render, actionsFor, reset() { searchEl.value = ""; render(); } };
}
