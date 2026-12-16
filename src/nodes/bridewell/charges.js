import { blockHeading as heading, compose, countStrip, element, keyList, part, tag } from "../../ui/dom.js";
import { formatCount, plural } from "../../rules/format.js";

export function createCharges({ rootEl, can, text, lists, wt, raw, options }) {
  const listEl = part(rootEl, "list");
  const keyEl = part(rootEl, "key");

  function chargeItem(charge) {
    const used = raw().charge_counts[charge.code] ?? 0;
    return {
      term: tag({ label: charge.label, tone: charge.tone, ...(lists.can("charges") && { onClick: () => void lists.edit("charges", charge.code), ariaLabel: `Edit ${charge.label}` }) }),
      description: compose("span", "", charge.description ?? "", element("small", "", [charge.field?.rangeLabel && `${charge.field.label}`, charge.reason_required ? "Reason required" : "Reason optional", `Charged ${plural(used, "time")}`].filter(Boolean).join(" · ")))
    };
  }

  function render() {
    part(rootEl, "intro").textContent = text(can("bridewell.control") ? "bridewell.charges.manage" : "bridewell.charges");
    const charges = wt().getCharges().forMethod();
    countStrip(charges.map((charge) => [charge.label, formatCount(raw().charge_counts[charge.code] ?? 0)]), part(rootEl, "stats"));
    listEl.replaceChildren(...options("method").map(({ value, label }) => compose("section", "panel stack", heading(label.toUpperCase()), keyList(element("dl", "key-list"), charges.filter((charge) => charge.method === value || !charge.method).map(chargeItem)))));
    wt().renderStatusKey(keyEl);
  }

  return { render, reset: render };
}
