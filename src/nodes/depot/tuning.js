import { blockHeading, compose, element, kickerOf, linkButton, listOr, meter, readout, tagsOr } from "../../ui/dom.js";
import { agentLabel, formatList, plural } from "../../rules/format.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { isWeapon, tuneEffect, tunesOf, withSerial } from "../../rules/armory.js";

export function createTuning({ rootEl, dialog, data, rpc, text, getAccess, canManage }, section) {
  const catalog = () => data.tuning.tunes;
  const labelOf = (key) => catalog().find((tune) => tune.key === key)?.label ?? key;
  const mine = () => data.tuning.specialists.find((row) => row.user_id === getAccess().userId)?.tunes ?? [];
  const choicesOf = (tunes) => tunes.map(({ key: value, label }) => ({ value, label }));
  const pipsOf = (item, key) => tunesOf(data.tuning, item.id).find((row) => row.tune.key === key)?.pips ?? 0;
  const tunable = (item) => canManage() && isWeapon(item) ? catalog().filter((tune) => pipsOf(item, tune.key) < tune.max_pips) : [];
  const specialistsOf = (key) => data.tuning.specialists.filter((row) => row.tunes.includes(key)).map((row) => row.agent_name);
  const tuneChoice = (tune) => ({ value: tune.key, label: [tune.label, specialistsOf(tune.key).length && `Specialists: ${formatList(specialistsOf(tune.key))}`].filter(Boolean).join(" · ") });

  function openTune(item, tunes) {
    const range = (key) => {
      const tune = tunes.find((entry) => entry.key === key);
      return { min: pipsOf(item, key) + 1, max: tune.max_pips };
    };
    let last = tunes[0].key;
    section.openChange(withSerial(item.name, item.serial), {
      code: "TUNING",
      submitLabel: "Record tune",
      note: text("depot.tuning"),
      reasonLabel: null,
      fields: [
        { name: "tune", label: "Category", type: "select", options: tunes.map(tuneChoice), required: true, value: last },
        { name: "pips", label: "Pips", type: "number", inputMode: "numeric", step: 1, required: true, ...range(last), value: range(last).min },
        { name: "reason", label: "Note", type: "textarea", rows: 2, maxLength: 500 }
      ],
      onChange: (values, form) => {
        if (values.tune === last) return;
        last = values.tune;
        Object.assign(form.elements.pips, range(last), { value: range(last).min });
      },
      run: ({ tune, pips, reason }) => rpc("armory_tune", { p_item_id: item.id, p_tune: tune, p_pips: Number(pips), p_reason: reason }),
      done: ({ tune, pips }) => `${labelOf(tune)} tuned to ${plural(Number(pips), "pip")} on ${item.name}.`
    });
  }

  function openSpecialists() {
    const blocks = [{ type: "content", content: listOr(data.tuning.specialists, (rows) => readout(rows.map((row) => ({ term: `${row.agent_name} · ${row.rank}`, description: tagsOr(row.tunes.map((key) => ({ label: labelOf(key), tone: "case" }))) }))), "No tuning specializations recorded.") }];
    if (!canManage()) return dialog.open({ kicker: kickerOf(rootEl), title: "Tuning specialists", blocks });
    section.openChange("Tuning specialists", {
      blocks,
      submitLabel: "Save your specializations",
      note: text("depot.tuning"),
      reasonLabel: null,
      fields: [{ name: "tunes", label: "Your specializations", type: "checkboxes", options: choicesOf(catalog()), value: mine() }],
      run: ({ tunes }) => rpc("armory_specializations_set", { p_tunes: tunes }),
      done: ({ tunes }) => tunes.length ? `You specialize in ${formatList(tunes.map(labelOf))}.` : "Your tuning specializations are cleared.",
      after: openSpecialists
    });
  }

  return {
    stat: () => ["Specialists", linkButton(String(data.tuning.specialists.length), `View tuning specialists, ${plural(data.tuning.specialists.length, "specialist")}`, openSpecialists)],
    actionsFor(item) {
      const tunes = tunable(item);
      return tunes.length ? [["Tune", () => openTune(item, tunes)]] : [];
    },
    details(item) {
      const rows = tunesOf(data.tuning, item.id);
      return rows.length ? [blockHeading("Tuning"), readout(rows.map(({ tune, pips, tuned_by_name: by, tuned_at: at }) => ({
        term: tune.label,
        description: compose("span", "", meter(pips, tune.max_pips), element("small", "", `${tuneEffect(tune, pips)} · ${agentLabel(by)} · ${getWorldDateLabel(at, "—")}`))
      })))] : [];
    }
  };
}
