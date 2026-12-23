import { cell, compose, element, itemVisual, linkButton } from "../../ui/dom.js";
import { NONE, clipText } from "../../rules/format.js";
import { DAEMON_CATEGORY, categoryIcon, describeOrder, sectionOf, unitState, withSerial } from "../../rules/armory.js";
import { codexImageOf } from "../../rules/codex.js";

const PLACES = { armory: "the Armory", garage: "the Garage" };
export const NOTES_FIELD = { name: "notes", label: "Notes", type: "textarea", rows: 2, maxLength: 500 };
export const SERIAL_FIELD = { name: "serial", label: "Serial", maxLength: 40 };

export const purchaseField = (purchases) => ({ name: "purchase_id", label: "Purchase ID", type: "select", options: [NONE, ...purchases.map(({ purchase_id: value, memo }) => ({ value, label: clipText(`${value} · ${memo}`, 64) }))] });
export const serialsField = (limit) => ({ ...SERIAL_FIELD, label: `Serials, one per line (${limit})`, type: "textarea", rows: 3, maxLength: undefined, wide: true });
export const serialsOf = (text) => text.split("\n").map((serial) => serial.trim()).filter(Boolean);

export const thumbnail = (images, { id, category, name }, large) => category === DAEMON_CATEGORY.id
  ? itemVisual({ image: codexImageOf(DAEMON_CATEGORY.codex, name), icon: categoryIcon(category) })
  : images.visual(images.portraitOf("model", id), categoryIcon(category), large);
export const partThumbnail = (images, entry) => images.visual(entry && images.portraitOf("part", entry.number), categoryIcon(entry?.category ?? "PART"));
export const itemLink = (item, label, openItem) => item ? linkButton(label, `Open the record for ${withSerial(item.name, item.serial)}`, () => openItem(item)) : label;
export const ledgerItem = (visual, label, detail) => cell(compose("div", "ledger-item", visual, compose("div", "ledger-name", element("strong", "", label), detail && element("small", "", detail))));
export const orderLink = (order, openOrder) => linkButton(describeOrder(order), `Open ${describeOrder(order)}`, () => openOrder(order));
export const placeOf = (category) => PLACES[sectionOf(category)];

export function pip(item) {
  const node = element("i", "pip");
  node.dataset.state = unitState(item);
  return node;
}
