import { actionBar, blockHeading as heading, button, codedPick, compose, countStrip, element, gauge, kickerOf, linkButton, marking, part, readout, recordHead, tag, toned } from "../../ui/dom.js";
import { postLabel } from "../../access.js";
import { setOptions } from "../../ui/fields.js";
import { showField } from "../../ui/forms.js";
import { historyBlock } from "../../ui/dialog.js";
import { classificationField } from "../../ui/classification.js";
import { documentBlock, documentSheet } from "../../ui/markdown.js";
import { rail } from "../../ui/rails.js";
import { createPicker, focusPressed } from "../../ui/navigation.js";
import { describe } from "../../ui/tips.js";
import { writer } from "../../db.js";
import { createCodeBook, entryField } from "../../rules/watchtower.js";
import { fromWorldInputKeeping, getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, toWorldInput } from "../../rules/dates.js";
import { NONE, agentLabel, formatCount, noneShown, personOptions, recordCode, textMatcher, toOptions } from "../../rules/format.js";

const EMPTY = { codes: [], entries: [], agents: [], cases: [], agreements: [], filing_kinds: [] };
const UNCLASSIFIED = "unclassified:";
const scheduled = (entry) => !entry.in_effect && !entry.ended_at && Date.parse(entry.effective_at) > Date.now();
const VIEWS = [
  { value: "", label: "In effect", match: (entry) => entry.in_effect },
  { value: "scheduled", label: "Scheduled", match: scheduled },
  { value: "ended", label: "Ended or expired", match: (entry) => !entry.in_effect && !scheduled(entry) },
  { value: "all", label: "All entries", match: () => true }
];
const RELEASE = "RELEASE";
const entryCode = (entry) => recordCode("REG", entry.id);
const when = (value) => getWorldDateTimeLabel(value, "—");
const timeInput = (name, label, value) => ({ name, label, type: "datetime-local", value: value ? toWorldInput(value) : "" });

function standing(entry) {
  if (entry.ended_at) return { label: "Ended", tone: "neutral", note: `Ended ${when(entry.ended_at)}${entry.ended_name ? ` by ${entry.ended_name}` : ""}` };
  if (scheduled(entry)) return { label: "Scheduled", tone: "warning", note: `Takes effect ${getRelativeLabel(entry.effective_at)}` };
  if (!entry.in_effect) return { label: "Expired", tone: "warning", note: `Expired ${when(entry.ends_at)}` };
  return { label: "In effect", tone: "case", note: entry.ends_at ? `Ends ${getRelativeLabel(entry.ends_at)}` : "Until ended" };
}

function termBand(entry, state) {
  const close = entry.ended_at ?? entry.ends_at;
  const span = close ? Date.parse(close) - Date.parse(entry.effective_at) : 0;
  const elapsed = Math.max(0, Math.min(Date.now(), close ? Date.parse(close) : Date.now()) - Date.parse(entry.effective_at));
  return toned(compose("div", "term-band",
    compose("p", "term-end", element("span", "data-label", "Effective"), element("b", "", when(entry.effective_at))),
    compose("div", "term-span", close ? gauge(elapsed, span) : element("span", "term-open"), element("span", "data-label", state.note)),
    compose("p", "term-end", element("span", "data-label", entry.ended_at ? "Ended" : "Ends"), element("b", "", close ? when(close) : "Until ended"))
  ), state.tone);
}

export function createRegister({ rootEl, dialog, rpc, can, text, getAccess, openCase, reloadRoster }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const kindsEl = part(rootEl, "kinds");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const addEl = part(rootEl, "add");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const picker = createPicker({ keyOf: (entry) => entry.id, onPick: renderEntry });
  let data = EMPTY;
  let codes = createCodeBook();
  let notice = "Loading the register…";
  let kind = "";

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

  function entryForm(entry) {
    const access = getAccess();
    const offices = access.leadershipPosts.filter((post) => post.key === "sac" || post.key.endsWith("-chief"));
    const officeKind = (kind) => ["ACTING", "APPOINTMENT", "ELECTION"].includes(kind);
    const selectedOffice = offices.find((post) => postLabel(post) === entry?.title);
    const historicalOffice = entry && officeKind(entry.kind) && !selectedOffice ? "historical:" : null;
    const kinds = codes.list("register_kind", entry?.kind).filter(({ value }) => data.filing_kinds.includes(value) || value === entry?.kind);
    const linked = (name, label, id, caption, options) => {
      const value = id == null ? "" : String(id);
      if (value && !options.some((option) => option.value === value)) options.push({ value, label: caption || value });
      return { name, label, type: "select", value, options: [NONE, ...options] };
    };
    const classification = classificationField(access, "register", entry ? entry.classification : null);
    const defaultClass = entry ? entry.classification : access.classified.register.default;
    // A filer without the configured clearance must consciously select an audience.
    classification.options = classification.options.map((option) => option.value ? option : { ...option, value: UNCLASSIFIED });
    classification.options.unshift({ value: "", label: "Choose an audience" });
    classification.value = defaultClass === null ? UNCLASSIFIED : defaultClass;
    const fields = [
      { name: "kind", label: "Kind", type: "select", value: entry?.kind ?? "", options: [{ value: "", label: "Choose a kind" }, ...kinds], required: true },
      linked("office", "Office", selectedOffice?.key ?? historicalOffice, entry?.title, offices.map((post) => ({ value: post.key, label: postLabel(post) }))),
      { name: "title", label: "Title", value: entry?.title ?? "", placeholder: "Use the entry kind", maxLength: 120, wide: true },
      entryField("Decision or record", { name: "body", value: entry?.body ?? "", required: true }),
      classification,
      linked("subject", "Member concerned", entry?.subject, entry?.subject_name, personOptions(data.agents)),
      linked("case", "Case", entry?.case_id, entry && caseLabel(entry), toOptions(data.cases, (row) => `${row.code} · ${row.title}`)),
      linked("agreement", "Agreement", entry?.agreement_id, entry?.agreement_title, toOptions(data.agreements, (row) => row.title)),
      { name: "authority", label: "Issuing authority", value: entry?.authority ?? "", placeholder: access.agentName, maxLength: 200, wide: true },
      timeInput("effective", "Effective (Pacific, defaults to now)", entry?.effective_at),
      timeInput("ends", "Ends (Pacific)", entry?.ends_at),
      ...(!entry && can("personnel.post") ? [{ name: "appointment", label: "Appointment action", type: "select", options: [{ value: "file", label: "File entry only" }, { value: "appoint", label: "File and appoint now" }] }] : []),
      ...(entry ? [{ name: "reason", label: "Reason for the correction", maxLength: 300, required: true, wide: true }] : [])
    ];
    let previousKind;
    let previousClass;
    const update = ({ kind, effective, ends: endTime }, form) => {
      const { office, classification, appointment } = form.elements;
      if (previousKind !== kind) {
        const grid = form.querySelector(".field-grid");
        let details = grid.querySelector(":scope > details");
        if (!details) {
          details = compose("details", "history field-wide", element("summary", "block-heading", "Optional details"), element("div", "field-grid"));
          grid.append(details);
        }
        const place = (name, required) => {
          const control = form.elements[name];
          const field = control.closest(".field");
          control.required = required;
          if (required) grid.insertBefore(field, details);
          else details.lastElementChild.append(field);
        };
        place("title", false);
        place("subject", officeKind(kind) || ["APPLICATION", "DISMISSAL", "DELEGATION", "RELEASE_DELEGATION", RELEASE].includes(kind));
        place("case", ["RELEASE_DELEGATION", RELEASE].includes(kind));
        place("agreement", kind === "AGREEMENT");
        place("authority", false);
        place("effective", false);
        place("ends", ["ACTING", "RELEASE_DELEGATION", RELEASE].includes(kind));
        if (entry) details.open = true;
        showField(form, "office", officeKind(kind));
        showField(form, "title", !officeKind(kind));
        previousKind = kind;
      }
      office.required = officeKind(kind);
      for (const option of office.options) {
        const sac = option.value === "sac";
        option.disabled = option.value === historicalOffice ? kind !== entry.kind : Boolean(option.value) && (kind === "ELECTION" ? !sac : kind === "APPOINTMENT" && sac);
      }
      if (office.selectedOptions[0]?.disabled) office.value = "";
      if (kind === "ELECTION" && office.value !== historicalOffice) office.value = "sac";
      const fixed = kind === "APPLICATION" ? "applications" : kind === "DISMISSAL" ? "command" : null;
      if (!classification.disabled) previousClass = classification.value;
      classification.value = fixed ?? previousClass;
      classification.disabled = Boolean(fixed);
      classification.required = !fixed;
      if (appointment) {
        const immediate = kind === "APPOINTMENT" && !effective && !endTime;
        showField(form, "appointment", immediate);
        if (!immediate) appointment.value = "file";
        form.querySelector("[type=submit]").textContent = appointment.value === "appoint" ? "File and appoint" : "File entry";
      }
    };
    return { fields, onChange: update, run: (values) => {
      if (!values.classification) throw new Error("Choose an available classification for this entry.");
      const audience = values.classification === UNCLASSIFIED ? null : values.classification;
      if (values.appointment === "appoint") return appoint("file_chief_appointment", {
        p_post: values.office, p_subject: values.subject, p_body: values.body, p_authority: values.authority,
        p_classification: audience, p_case: Number(values.case) || null, p_agreement: Number(values.agreement) || null
      }, (id) => picker.select(id));
      const office = offices.find((post) => post.key === values.office);
      const title = officeKind(values.kind) ? (office ? postLabel(office) : entry?.title) : values.title;
      return save(entry)({ ...values, classification: audience, title });
    } };
  }

  const save = (entry) => (values) => write("command_register_save", {
    p_id: entry?.id ?? null, p_kind: values.kind, p_title: values.title, p_body: values.body, p_authority: values.authority,
    p_subject: values.subject || null, p_case: values.case ? Number(values.case) : null, p_agreement: values.agreement ? Number(values.agreement) : null,
    p_effective: fromWorldInputKeeping(values.effective, entry?.effective_at), p_ends: fromWorldInputKeeping(values.ends, entry?.ends_at),
    p_classification: values.classification || null, p_reason: values.reason ?? null, p_seen: entry?.updated_at ?? null
  }, (id) => picker.select(id ?? entry.id));

  const openNew = () => openForm("File register entry", { submitLabel: "File entry", ...entryForm() });
  const openCorrect = (entry) => openForm(`Correct ${entryCode(entry)}`, { submitLabel: "Save correction", note: "The original entry is kept beside the correction, with its author, reason and time (SOP B.2.2).", ...entryForm(entry) });
  const openEnd = (entry) => openForm(`End ${entryCode(entry)}`, {
    submitLabel: "End entry",
    note: entry.kind === RELEASE ? "Ending a release closes access for the recipient unless another applicable release is in effect." : "The entry stays in the register as ended.",
    fields: [{ name: "reason", label: "Reason", maxLength: 1000, required: true, wide: true }],
    run: ({ reason }) => write("command_register_end", { p_id: entry.id, p_reason: reason, p_seen: entry.updated_at })
  });

  const superseded = (note) => {
    const original = note.details?.original ?? {};
    return compose("section", "superseded",
      heading(`SUPERSEDED ${getWorldDateLabel(note.addedAt)}`),
      readout([{ term: "Was", description: original.title ?? "—" }, { term: "Authority", description: original.authority ?? "—" }, { term: "Corrected by", description: agentLabel(note.author) }, { term: "Reason", description: note.text }], "readout readout-stack"));
  };

  function renderEntry(entry) {
    detailEl.hidden = !entry;
    if (!entry) return;
    const type = kindOf(entry);
    const state = standing(entry);
    const spec = entry.classification && getAccess().classification(entry.classification);
    const corrections = (entry.notes ?? []).filter((note) => note.kind === "CORRECTED");
    const caseItem = entry.case_id && (entry.case_title ? linkButton(caseLabel(entry), `Open ${entry.case_code}`, () => void openCase(entry.case_id).catch(console.error)) : entry.case_code);
    detailEl.replaceChildren(
      recordHead({ icon: "command", kicker: `NETWATCH // COMMAND // ${type.label.toUpperCase()}`, title: entry.title, code: entryCode(entry), meta: `Filed ${getWorldDateLabel(entry.created_at)}`, mark: state }),
      termBand(entry, state),
      ...actionBar(entry.can_edit && can("register.write") ? [...(entry.kind === "ACTING" && entry.authority === "Emergency COMMAND succession" ? [] : [["Correct", () => openCorrect(entry)]]), ["End", () => openEnd(entry)]] : []),
      ...(entry.kind === RELEASE && entry.case_id ? [toned(compose("div", "callout", element("span", "data-label", `NCPD release · ${entry.case_code} · ${state.label}`), element("p", "", text("command.register.release"))), entry.in_effect ? "danger" : "neutral")] : []),
      documentSheet(
        rail("register-record", "register record", "stack case-rail",
          heading("RECORD"),
          readout([
            { term: "Kind", description: tag(type) },
            { term: "Authority", description: entry.authority },
            ...(entry.subject_name ? [{ term: "Member concerned", description: agentLabel(entry.subject_name) }] : []),
            ...(caseItem ? [{ term: "Case", description: caseItem }] : []),
            ...(entry.agreement_title ? [{ term: "Agreement", description: entry.agreement_title }] : []),
            ...(spec ? [{ term: "Classification", description: marking(spec) }] : []),
            { term: "Filed by", description: `${agentLabel(entry.filer_name)} · ${when(entry.created_at)}` }
          ], "readout readout-stack")
        ),
        [documentBlock({ label: "ENTRY", title: `${entryCode(entry)} entry`, text: entry.body })],
        entry.notes?.length ? [...corrections.toReversed().map(superseded), historyBlock("REGISTER HISTORY", entry.notes)] : []
      )
    );
  }

  function chip(value, label, count, tone) {
    const node = toned(button("", () => { kind = kind === value ? "" : value; render(); }, "chip"), tone);
    node.append(compose("span", "", label), element("b", "", formatCount(count)));
    node.setAttribute("aria-pressed", String(kind === value));
    return describe(node, value ? `Show only ${label.toLowerCase()} entries.` : "Show every kind.");
  }

  const entryPick = (entry) => {
    const state = standing(entry);
    return codedPick({ title: entry.title, detail: [kindOf(entry).label, state.label === "In effect" ? state.note : state.label].join(" · "), code: entryCode(entry), tone: state.label === "In effect" ? kindOf(entry).tone : state.tone });
  };

  function render() {
    addEl.hidden = !can("register.write") || !data.filing_kinds.length;
    const view = VIEWS.find((option) => option.value === viewEl.value) ?? VIEWS[0];
    const matches = textMatcher(searchEl.value);
    const inView = data.entries.filter((entry) => view.match(entry) && matches([entryCode(entry), entry.title, entry.body, entry.authority, kindOf(entry).label, entry.subject_name, caseLabel(entry), entry.agreement_title, entry.filer_name]));
    const shown = inView.filter((entry) => !kind || entry.kind === kind).sort((a, b) => Date.parse(b.effective_at) - Date.parse(a.effective_at));
    const live = data.entries.filter((entry) => entry.in_effect);
    const pending = data.entries.filter(scheduled).length;
    countStrip([["In effect", live.length], ["Scheduled", pending], ["Ending in 7 days", live.filter((entry) => entry.ends_at && Date.parse(entry.ends_at) - Date.now() < 7 * 86_400_000).length], ["Ended or expired", data.entries.length - live.length - pending]], part(rootEl, "stats"));
    kindsEl.replaceChildren(chip("", "All kinds", inView.length), ...codes.list("register_kind").map(({ value, label, tone }) => [value, label, inView.filter((entry) => entry.kind === value).length, tone]).filter(([value, , count]) => count || value === kind).map((args) => chip(...args)));
    picker.drawList(listEl, {
      groups: [...Map.groupBy(shown, (entry) => getWorldDateLabel(entry.effective_at))].map(([label, rows]) => ({ label, rows })),
      entry: entryPick,
      emptyText: noneShown("entries", data.entries.length, notice)
    });
  }

  setOptions(viewEl, VIEWS);
  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  addEl.addEventListener("click", openNew);

  return {
    load,
    render,
    focus: () => focusPressed(listEl),
    reset() {
      data = EMPTY;
      codes = createCodeBook();
      notice = "Loading the register…";
      kind = "";
      searchEl.value = "";
      viewEl.value = "";
      render();
    }
  };
}
