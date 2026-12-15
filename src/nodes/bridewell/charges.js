import { blockHeading as heading, compose, countStrip, element, keyList, kickerOf, part, tag } from "../../ui/dom.js";
import { TONES, formatCount, plural } from "../../rules/format.js";

export function createCharges({ rootEl, dialog, can, text, write, wt, raw, options }) {
  const listEl = part(rootEl, "list");
  const keyEl = part(rootEl, "key");
  const openForm = dialog.formIn(kickerOf(rootEl));
  const canControl = () => can("bridewell.control");

  const openCharge = (charge) => openForm(charge.label, {
    submitLabel: "Save charge",
    note: "Changes the charge for every trace recorded from now on. Traces already recorded keep what they were charged.",
    fields: [
      { name: "label", label: "Name", value: charge.label, maxLength: 40, required: true },
      { name: "tone", label: "Color", type: "select", value: charge.tone, options: TONES },
      ...(charge.field ? [{ name: "min", label: "Least", type: "number", value: charge.value_min, min: 1, step: 1, required: true }, { name: "max", label: "Most", type: "number", value: charge.value_max, min: 1, step: 1, required: true }] : []),
      { name: "description", label: "When it applies", type: "textarea", rows: 4, maxLength: 600, value: charge.description ?? "", required: true }
    ],
    run: (values) => write("bridewell_charge_update", { p_code: charge.code, p_label: values.label, p_description: values.description, p_tone: values.tone, p_min: charge.field ? Number(values.min) : null, p_max: charge.field ? Number(values.max) : null })
  });

  function chargeItem(charge) {
    const used = raw().charge_counts[charge.code] ?? 0;
    return {
      term: tag({ label: charge.label, tone: charge.tone, ...(canControl() && { onClick: () => openCharge(charge), ariaLabel: `Edit ${charge.label}` }) }),
      description: compose("span", "", charge.description ?? "", element("small", "", [charge.field?.rangeLabel && `${charge.field.label}`, charge.reason_required ? "Reason required" : "Reason optional", `Charged ${plural(used, "time")}`].filter(Boolean).join(" · ")))
    };
  }

  function render() {
    part(rootEl, "intro").textContent = text(canControl() ? "bridewell.charges.manage" : "bridewell.charges");
    const charges = wt().getCharges();
    const methods = options("method");
    countStrip(charges.list.map((charge) => [charge.label, formatCount(raw().charge_counts[charge.code] ?? 0)]), part(rootEl, "stats"));
    listEl.replaceChildren(...methods.map(({ value, label }) => compose("section", "panel stack", heading(label.toUpperCase()), keyList(element("dl", "key-list"), charges.list.filter((charge) => charge.method === value || !charge.method).map(chargeItem)))));
    wt().renderStatusKey(keyEl);
  }

  return { render, reset: render };
}
