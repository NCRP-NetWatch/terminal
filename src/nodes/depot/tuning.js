import { blockHeading, compose, element, kickerOf, linkButton, meter, readout, tagsOr } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { setOptions } from "../../ui/fields.js";
import { showField } from "../../ui/forms.js";
import { createRosterView } from "../../ui/roster.js";
import { agentLabel, formatList, plural } from "../../rules/format.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { isWeapon, tuneEffect, tunesOf, withSerial } from "../../rules/armory.js";

export function createTuning({ rootEl, dialog, data, rpc, text, getAccess, canManage, getRows }, section) {
  const catalog = () => data.tuning.tunes;
  const labelOf = (key) => catalog().find((tune) => tune.key === key)?.label ?? key;
  const mine = () => data.tuning.specialists.find((row) => row.user_id === getAccess().userId)?.tunes ?? [];
  const choicesOf = (tunes) => tunes.map(({ key: value, label }) => ({ value, label }));
  const pipsOf = (item, key) => tunesOf(data.tuning, item.id).find((row) => row.tune.key === key)?.pips ?? 0;
  const tunable = (item) => canManage() && isWeapon(item) ? catalog().filter((tune) => pipsOf(item, tune.key) < tune.max_pips) : [];
  const specialistsOf = (key) => data.tuning.specialists.filter((row) => row.tunes.includes(key)).map((row) => row.agent_name);
  const records = (filter = () => true) => (data.tuning.records ?? []).filter(filter);
  const itemName = (id) => { const item = getRows().find((row) => row.id === id); return item ? withSerial(item.name, item.serial) : "Removed item"; };
  const lineText = (line) => [`${labelOf(line.tune)} ${line.from} → ${line.to}`, line.note].filter(Boolean).join(" · ");
  const recordNote = (record, title) => ({ title, text: record.lines.map(lineText).join("\n"), meta: record.note ?? "", author: agentLabel(record.tuned_by_name), addedAt: record.tuned_at });

  function openTune(item, tunes) {
    const pipsField = (tune) => `pips_${tune.key}`;
    const noteField = (tune) => `note_${tune.key}`;
    section.openChange(withSerial(item.name, item.serial), {
      code: "TUNING",
      submitLabel: "Record tune",
      note: text("depot.tuning"),
      reasonLabel: null,
      fields: [
        { name: "tunes", label: "Categories tuned this session", type: "checkboxes", required: true, value: [], options: tunes.map((tune) => ({ value: tune.key, label: [tune.label, `now ${pipsOf(item, tune.key)} of ${tune.max_pips}`, specialistsOf(tune.key).length && `Specialists: ${formatList(specialistsOf(tune.key))}`].filter(Boolean).join(" · ") })), wide: true },
        ...tunes.flatMap((tune) => [
          { name: pipsField(tune), label: `${tune.label} pips`, type: "number", inputMode: "numeric", step: 1, min: pipsOf(item, tune.key) + 1, max: tune.max_pips, value: pipsOf(item, tune.key) + 1 },
          { name: noteField(tune), label: `${tune.label} note`, maxLength: 200 }
        ]),
        { name: "note", label: "Session note", type: "textarea", rows: 2, maxLength: 500 }
      ],
      onChange: (values, form) => tunes.forEach((tune) => [pipsField(tune), noteField(tune)].forEach((name) => showField(form, name, values.tunes.includes(tune.key)))),
      run: (values) => rpc("armory_tune", { p_item_id: item.id, p_tunes: values.tunes.map((key) => ({ tune: key, pips: Number(values[`pips_${key}`]), note: values[`note_${key}`] || null })), p_note: values.note || null }),
      done: ({ tunes: keys }) => `${formatList(keys.map(labelOf))} tuned on ${item.name}.`
    });
  }

  function tuningLog() {
    const filterEl = element("select", "field-compact");
    const listEl = element("div");
    filterEl.name = "tuning_category";
    filterEl.setAttribute("aria-label", "Filter tuning records by category");
    setOptions(filterEl, [{ value: "", label: "Every category" }, ...choicesOf(catalog())]);
    const draw = () => listEl.replaceChildren(notesList(records((record) => !filterEl.value || record.lines.some((line) => line.tune === filterEl.value)).map((record) => recordNote(record, itemName(record.item_id))), "No tuning recorded."));
    filterEl.addEventListener("input", draw);
    draw();
    return compose("div", "stack", compose("div", "filter-bar", compose("label", "", "Category ", filterEl)), listEl);
  }

  function specialistRoster(people) {
    const byUser = new Map(people.map((person) => [person.user_id, person]));
    const rows = data.tuning.specialists.map((row) => ({ ...(byUser.get(row.user_id) ?? { agent_name: row.agent_name, rank: row.rank }), tunes: row.tunes }));
    return createRosterView({ label: "Tuning specialists", columns: ["agent", "rank", "node", { key: "tunes", label: "Specializations", cell: (person) => compose("td", "", tagsOr(person.tunes.map((key) => ({ label: labelOf(key), tone: "case" })))) }], rows, emptyText: "No tuning specializations recorded." }).el;
  }

  async function openTuning() {
    const people = await rpc("roster").catch(() => []);
    const blocks = [{ type: "content", heading: "Specialists", content: specialistRoster(people) }, { type: "content", heading: "Tuning records", content: tuningLog() }];
    if (!canManage()) return dialog.open({ kicker: kickerOf(rootEl), title: "Weapon tuning", blocks });
    section.openChange("Weapon tuning", {
      blocks,
      submitLabel: "Save your specializations",
      note: text("depot.tuning"),
      reasonLabel: null,
      fields: [{ name: "tunes", label: "Your specializations", type: "checkboxes", options: choicesOf(catalog()), value: mine() }],
      run: ({ tunes }) => rpc("armory_specializations_set", { p_tunes: tunes }),
      done: ({ tunes }) => tunes.length ? `You specialize in ${formatList(tunes.map(labelOf))}.` : "Your tuning specializations are cleared.",
      after: openTuning
    });
  }

  return {
    stat: () => ["Specialists", linkButton(String(data.tuning.specialists.length), `View weapon tuning, ${plural(data.tuning.specialists.length, "specialist")}`, () => void openTuning())],
    actionsFor(item) {
      const tunes = tunable(item);
      return tunes.length ? [["Tune", () => openTune(item, tunes)]] : [];
    },
    details(item) {
      const rows = tunesOf(data.tuning, item.id);
      const log = records((record) => record.item_id === item.id);
      return rows.length ? [blockHeading("Tuning"), readout(rows.map(({ tune, pips, tuned_by_name: by, tuned_at: at }) => ({
        term: tune.label,
        description: compose("span", "", meter(pips, tune.max_pips), element("small", "", `${tuneEffect(tune, pips)} · ${agentLabel(by)} · ${getWorldDateLabel(at, "—")}`))
      }))), ...(log.length ? [notesList(log.map((record) => recordNote(record, `Tuning · ${plural(record.lines.length, "category", "categories")}`)), "")] : [])] : [];
    }
  };
}
