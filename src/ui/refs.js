import { button } from "./dom.js";

const SOP_REF = /\bSOP ([A-Z](?:\.\s?\d+)+)/g;
export const sopCode = (text) => text.replace(/\s+/g, "");
export const sopButton = (label, code, onClick = (event) => event.currentTarget.dispatchEvent(new CustomEvent("sop-ref", { bubbles: true, detail: code }))) => Object.assign(button(label, onClick, "link-button"), { title: `Open ${label}` });

export function linkRefs(root, make = sopButton, pattern = SOP_REF) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.parentElement.closest("button, a, h1, h2, h3, h4, h5, h6") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const found = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.data.search(pattern) >= 0) found.push(node);
  for (const node of found) {
    const pieces = [];
    let last = 0;
    for (const match of node.data.matchAll(pattern)) {
      pieces.push(node.data.slice(last, match.index), make(match[0], sopCode(match[1])));
      last = match.index + match[0].length;
    }
    if (last) node.replaceWith(...pieces, node.data.slice(last));
  }
}
