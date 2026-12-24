import { actionBar, blockHeading as heading, codedPick, compose, element, kickerOf, linkButton, marking, part, readout, recordHead, toned } from "../../ui/dom.js";
import { postLabel } from "../../access.js";
import { setOptions } from "../../ui/fields.js";
import { showField } from "../../ui/forms.js";
import { historyBlock } from "../../ui/dialog.js";
import { classificationField } from "../../ui/classification.js";
import { documentBlock, documentSheet, markdownDownload } from "../../ui/markdown.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { writer } from "../../db.js";
import { createCodeBook, entryField } from "../../rules/watchtower.js";
import { byDay, fromWorldInputKeeping, getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, toWorldInput } from "../../rules/dates.js";
import { NONE, agentLabel, noneShown, personOptions, recordCode, textMatcher, toOptions } from "../../rules/format.js";

const EMPTY = { codes: [], entries: [], agents: [], cases: [], filing_kinds: [], fixed_classifications: {} };
const UNCLASSIFIED = "unclassified:";
const VIEWS = [
  { value: "", label: "In effect", match: (entry) => entry.in_effect },
  { value: "ended", label: "Ended or expired", match: (entry) => !entry.in_effect },
  { value: "all", label: "All entries", match: () => true }
];
const RELEASE = "RELEASE";
const SAC_RESULTS = ["ELECTION", "VACANCY"];
const ROSTER_RESULTS = [...SAC_RESULTS, "DISMISSAL", "RESIGNATION"];
const entryCode = (entry) => recordCode("REG", entry.id);
const when = (value) => getWorldDateTimeLabel(value, "—");
const needsEnd = (kind) => ["ACTING", "DELEGATION", RELEASE].includes(kind);

function standing(entry) {
  if (entry.ended_at) return { label: "Ended", tone: "neutral", note: `Ended ${when(entry.ended_at)}${entry.ended_name ? ` by ${entry.ended_name}` : ""}` };
  if (!entry.in_effect) return { label: "Expired", tone: "warning", note: `Expired ${when(entry.ends_at)}` };
  return { label: "In effect", tone: "case", note: entry.ends_at ? `Ends ${getRelativeLabel(entry.ends_at)}` : "Until ended" };
}

export function createRegister({ rootEl, dialog, rpc, can, text, getAccess, openCase, reloadRoster, personnel }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const addEl = part(rootEl, "add");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (entry) => entry.id, onPick: renderEntry });
  let data = EMPTY;
  let codes = createCodeBook();
  let notice = "Loading the register…";

  async function load() {
    if (!can("register.view")) return;
    const access = getAccess();
    const result = await rpc("command_register");
    if (access !== getAccess()) return;
    data = { ...EMPTY, ...result };
    codes = createCodeBook(data.codes);
    notice = "";
    render();
  }

  const write = writer(rpc, load);
  const appoint = writer(rpc, () => Promise.all([load(), reloadRoster()]));
  const kindOf = (entry) => codes.of("register_kind", entry.kind);
  const caseLabel = (entry) => [entry.case_code, entry.case_title].filter(Boolean).join(" · ");

  function entryForm(entry, preset) {
    const access = getAccess();
    const offices = access.leadershipPosts.filter((post) => post.filing_kinds?.length);
    const officeKind = (kind) => offices.some((post) => post.filing_kinds.includes(kind));
    const selectedOffice = offices.find((post) => postLabel(post) === entry?.title);
    const historicalOffice = entry && officeKind(entry.kind) && !selectedOffice ? "historical:" : null;
    const kinds = codes.list("register_kind", entry?.kind).filter(({ value }) => entry ? value === entry.kind : data.filing_kinds.includes(value));
    const linked = (name, label, id, caption, options) => {
      const value = id == null ? "" : String(id);
      if (value && !options.some((option) => option.value === value)) options.push({ value, label: caption || value });
      return { name, label, type: "select", value, options: [NONE, ...options] };
    };
    const classification = classificationField(access, "register", entry ? entry.classification : null);
    const defaultClass = entry ? entry.classification : access.classified.register.default;
    classification.options = classification.options.map((option) => option.value ? option : { ...option, value: UNCLASSIFIED });
    classification.options.unshift({ value: "", label: "Choose an audience" });
    classification.value = defaultClass === null ? UNCLASSIFIED : defaultClass;
    const fields = [
      { name: "kind", label: "Kind", type: "select", value: entry?.kind ?? preset?.kind ?? (kinds.length === 1 ? kinds[0].value : ""), options: kinds.length === 1 ? kinds : [{ value: "", label: "Choose a kind" }, ...kinds], required: true },
      linked("office", "Office", selectedOffice?.key ?? historicalOffice, entry?.title, offices.map((post) => ({ value: post.key, label: postLabel(post) }))),
      entryField("Decision", { name: "body", value: entry?.body ?? "", required: true }),
      classification,
      linked("subject", "Agent concerned", entry?.subject ?? preset?.subject, entry?.subject_name, personOptions(data.agents)),
      linked("case", "Case", entry?.case_id, entry && caseLabel(entry), toOptions(data.cases, (row) => `${row.code} · ${row.title}`)),
      { name: "ends", label: "Ends (Pacific)", type: "datetime-local", value: entry?.ends_at ? toWorldInput(entry.ends_at) : "" },
      ...(!entry && can("personnel.post") ? [{ name: "appointment", label: "Appointment action", type: "select", options: [{ value: "file", label: "File entry only" }, { value: "appoint", label: "File and appoint now" }] }] : []),
      ...(entry ? [{ name: "reason", label: "Reason for the correction", maxLength: 300, required: true, wide: true }] : [])
    ];
    let previousKind;
    let previousClass;
    const update = ({ kind }, form) => {
      const { office, classification, appointment } = form.elements;
      if (previousKind !== kind) {
        const release = kind === RELEASE;
        const term = needsEnd(kind);
        showField(form, "office", officeKind(kind) && !SAC_RESULTS.includes(kind));
        showField(form, "subject", Boolean(kind));
        showField(form, "case", release);
        showField(form, "ends", term);
        form.elements.subject.required = Boolean(kind);
        form.elements.case.required = release;
        form.elements.ends.required = term;
        const people = data.agents.filter((person) => person.user_id !== access.userId && Boolean(person.ncpd) === release);
        const choices = linked("subject", "", entry?.subject, entry?.subject_name, personOptions(people)).options;
        choices[0] = { value: "", label: release ? "Choose an NCPD recipient" : "Choose an agent" };
        setOptions(form.elements.subject, choices);
        if (!previousKind && preset?.subject) form.elements.subject.value = preset.subject;
        previousKind = kind;
      }
      if (preset) {
        showField(form, "kind", false);
        showField(form, "subject", false);
      }
      office.required = officeKind(kind);
      const eligible = offices.filter((post) => post.filing_kinds.includes(kind));
      for (const option of office.options) option.disabled = Boolean(option.value && option.value !== historicalOffice && !eligible.some((post) => post.key === option.value));
      if (office.selectedOptions[0]?.disabled) office.value = "";
      if (eligible.length === 1 && office.value !== historicalOffice) office.value = eligible[0].key;
      const fixed = Object.hasOwn(data.fixed_classifications, kind) ? data.fixed_classifications[kind] ?? UNCLASSIFIED : undefined;
      if (!classification.disabled) previousClass = classification.value;
      classification.value = fixed ?? previousClass;
      classification.disabled = Boolean(fixed);
      classification.required = !fixed;
      if (appointment) {
        const immediate = kind === "APPOINTMENT";
        showField(form, "appointment", immediate);
        if (!immediate) appointment.value = "file";
        form.querySelector("[type=submit]").textContent = appointment.value === "appoint" ? "File and appoint" : "File entry";
      }
    };
    return { fields, onChange: update, run: (values) => {
      if (!values.classification) throw new Error("Choose an available classification for this entry.");
      const audience = values.classification === UNCLASSIFIED ? null : values.classification;
      if (values.appointment === "appoint") return appoint("file_chief_appointment", {
        p_post: values.office, p_subject: values.subject, p_body: values.body, p_classification: audience
      }, (id) => picker.select(id));
      const office = offices.find((post) => post.key === values.office);
      const title = officeKind(values.kind) ? (office ? postLabel(office) : entry?.title) : null;
      return save(entry)({ ...values, classification: audience, title });
    } };
  }

  const save = (entry) => (values) => (ROSTER_RESULTS.includes(values.kind) && !entry ? appoint : write)("command_register_save", {
    p_id: entry?.id ?? null, p_kind: values.kind, p_title: values.title, p_body: values.body,
    p_subject: values.subject || null, p_case: values.kind === RELEASE ? Number(values.case) || null : null,
    p_ends: needsEnd(values.kind) ? fromWorldInputKeeping(values.ends, entry?.ends_at) : null,
    p_classification: values.classification || null, p_reason: values.reason ?? null, p_seen: entry?.updated_at ?? null
  }, (id) => picker.select(id ?? entry.id));

  const openNew = () => openForm("File register entry", { submitLabel: "File entry", ...entryForm() });
  const openCorrect = (entry) => openForm(`Correct ${entryCode(entry)}`, { submitLabel: "Save correction", note: text("command.register.correct"), ...entryForm(entry) });
  const openEnd = (entry) => openForm(`End ${entryCode(entry)}`, {
    submitLabel: "End entry",
    note: entry.kind === RELEASE ? "The recipient loses access to the case unless another release covers it (SOP C.3)." : "The entry stays in the register, marked as ended.",
    fields: [{ name: "reason", label: "Reason", maxLength: 1000, required: true, wide: true }],
    run: ({ reason }) => write("command_register_end", { p_id: entry.id, p_reason: reason, p_seen: entry.updated_at })
  });

  const superseded = (note) => {
    const original = note.details?.original ?? {};
    return compose("section", "superseded",
      heading(`SUPERSEDED ${getWorldDateLabel(note.addedAt)}`),
      readout([{ term: "Was", description: original.title ?? "—" }, { term: "Authority", description: original.authority ?? "—" }, { term: "Corrected by", description: agentLabel(note.author) }, { term: "Reason", description: note.text }], "readout readout-stack"));
  };

  async function appointmentNotice(entry) {
    const { entries } = await rpc("command_register");
    const current = entries.find((row) => row.id === entry.id && row.updated_at === entry.updated_at);
    if (!current) throw new Error("Reopen the appointment to check its current status and access.");
    const mark = getAccess().classification(current.classification);
    if (current.classification && !mark) throw new Error("Refresh to load the current classification.");
    return [mark?.marking, "# Notice of appointment", entryCode(current) + " · " + current.title,
      current.subject_name + " · Effective " + when(current.effective_at), current.body,
      "Authority — " + current.authority, "Filed by " + agentLabel(current.filer_name) + " · " + when(current.created_at),
      standing(current).label + " · " + standing(current).note].filter(Boolean).join("\n\n");
  }

  function renderEntry(entry) {
    detailEl.hidden = !entry;
    if (!entry) return;
    const type = kindOf(entry);
    const state = standing(entry);
    const spec = entry.classification && getAccess().classification(entry.classification);
    const corrections = (entry.notes ?? []).filter((note) => note.kind === "CORRECTED");
    const caseItem = entry.case_id && (entry.case_title ? linkButton(caseLabel(entry), `Open ${entry.case_code}`, () => void openCase(entry.case_id).catch(console.error)) : entry.case_code);
    detailEl.replaceChildren(
      recordHead({ icon: "command", kicker: `NETWATCH // COMMAND // ${type.label.toUpperCase()}`, title: entry.title, code: entryCode(entry), meta: [`Effective ${when(entry.effective_at)}`, entry.ended_at ? state.note : entry.ends_at && `Ends ${when(entry.ends_at)}`].filter(Boolean).join(" · "), mark: state }),
      ...actionBar(entry.can_edit && can("register.write") ? [...(!data.filing_kinds.includes(entry.kind) || !entry.can_correct ? [] : [["Correct", () => openCorrect(entry)]]), ["End", () => openEnd(entry)]] : []),
      ...(entry.kind === "APPOINTMENT" ? [markdownDownload(() => appointmentNotice(entry), entryCode(entry))] : []),
      ...(entry.kind === RELEASE && entry.case_id ? [toned(compose("div", "callout", element("span", "data-label", `NCPD release · ${entry.case_code} · ${state.label}`), element("p", "", text("command.register.release"))), entry.in_effect ? "danger" : "neutral")] : []),
      documentSheet({
        key: "register-record",
        label: "RECORD",
        facts: [
          { term: "Authority", description: entry.authority },
          ...(entry.subject_name ? [{ term: "Agent concerned", description: personnel.canOpen(entry.subject) && !data.agents.some((person) => person.user_id === entry.subject && person.ncpd) ? linkButton(entry.subject_name, `Open personnel file for ${entry.subject_name}`, () => void personnel.open(entry.subject)) : agentLabel(entry.subject_name) }] : []),
          ...(caseItem ? [{ term: "Case", description: caseItem }] : []),
          ...(spec ? [{ term: "Classification", description: marking(spec) }] : []),
          { term: "Filed by", description: `${agentLabel(entry.filer_name)} · ${when(entry.created_at)}` }
        ],
        main: [documentBlock({ label: "ENTRY", title: `${entryCode(entry)} entry`, text: entry.body })],
        side: entry.notes?.length ? [...corrections.toReversed().map(superseded), historyBlock("REGISTER HISTORY", entry.notes)] : []
      })
    );
  }

  const entryPick = (entry) => {
    const state = standing(entry);
    return codedPick({ title: entry.title, detail: [entry.subject_name || kindOf(entry).label, state.label === "In effect" ? state.note : state.label].join(" · "), code: entryCode(entry), tone: state.label === "In effect" ? kindOf(entry).tone : state.tone });
  };

  function render() {
    addEl.hidden = !can("register.write") || !data.filing_kinds.length;
    const view = VIEWS.find((option) => option.value === viewEl.value) ?? VIEWS[0];
    const matches = textMatcher(searchEl.value);
    const shown = data.entries.filter((entry) => view.match(entry) && matches([entryCode(entry), entry.title, entry.body, entry.authority, kindOf(entry).label, entry.subject_name, caseLabel(entry), entry.filer_name]));
    picker.drawList(listEl, {
      groups: byDay(shown, (entry) => entry.effective_at),
      entry: entryPick,
      emptyText: noneShown("entries", data.entries.length, notice)
    });
  }

  setOptions(viewEl, VIEWS);
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  addEl.addEventListener("click", openNew);

  return {
    all: () => data.entries,
    find: (id) => data.entries.find((entry) => entry.id === Number(id)),
    forMember: (id) => data.entries.filter((entry) => entry.subject === id),
    reveal(entry) {
      viewEl.value = "all";
      searchEl.value = "";
      if (entry) picker.select(entry.id);
      render();
    },
    appointment(person, saved) {
      if (!data.filing_kinds.includes("APPOINTMENT") || !data.agents.some((agent) => agent.user_id === person.user_id && !agent.ncpd && agent.user_id !== getAccess().userId)) return null;
      const form = entryForm(null, { kind: "APPOINTMENT", subject: person.user_id });
      return ["File appointment", () => openForm(`Appoint ${person.agent_name}`, {
        note: "Name the office and record the decision (SOP B.5.2). Filing alone leaves the present officeholder in place.", submitLabel: "File entry", ...form,
        run: async (values) => await form.run(values) ?? saved()
      })];
    },
    load,
    render,
    focus: () => focusPressed(listEl),
    reset() {
      data = EMPTY;
      codes = createCodeBook();
      notice = "Loading the register…";
      searchEl.value = "";
      viewEl.value = "";
      render();
    }
  };
}
