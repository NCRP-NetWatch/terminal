import { blockHeading as heading, compose, countStrip, element, part } from "../../ui/dom.js";
import { formatCount, plural } from "../../rules/format.js";

export function createCharges({ rootEl, can, text, wt, raw, options }) {
  const listEl = part(rootEl, "list");
  const keyEl = part(rootEl, "key");

  function chargeList(rows) {
    const list = element("dl", "key-list");
    wt().renderChargeKey(list, rows, (charge) => `Charged ${plural(raw().charge_counts[charge.code] ?? 0, "time")}`);
    return list;
  }

  function render() {
    part(rootEl, "intro").textContent = text(can("bridewell.control") ? "bridewell.charges.manage" : "bridewell.charges");
    const charges = wt().getCharges().forMethod();
    countStrip(charges.map((charge) => [charge.label, formatCount(raw().charge_counts[charge.code] ?? 0)]), part(rootEl, "stats"));
    listEl.replaceChildren(...options("method").map(({ value, label }) => compose("section", "panel stack", heading(label.toUpperCase()), chargeList(charges.filter((charge) => charge.method === value || !charge.method)))));
    wt().renderStatusKey(keyEl);
  }

  return { render, reset: render };
}
