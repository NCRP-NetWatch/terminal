import { button } from "./dom.js";

const SOP_REF = /\bSOP\s+([A-Z](?:\.\s?\d+)+)(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)[A-Z](?:\.\s?\d+)+)*/g;
const PAREN_REF = /\((?:see\s+)?(?:SOP\s+)?[A-Z](?:\.\s?\d+)+(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*;\s*)(?:SOP\s+)?[A-Z](?:\.\s?\d+)+)*\)/g;
const SKIP = "button, a, h1, h2, h3, h4, h5, h6, textarea, select, script, style, [contenteditable=true], svg";
export const sopCode = (text) => text.replace(/\s+/g, "");
export const sopButton = (label, code, onClick = (event) => event.currentTarget.dispatchEvent(new CustomEvent("sop-ref", { bubbles: true, detail: code }))) => Object.assign(button(label, onClick, "link-button sop-ref"), { title: `Open ${label}` });

function referencePieces(text, make, pattern) {
  const pieces = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    pieces.push(text.slice(last, match.index));
    if (pattern === SOP_REF) {
      let start = 0;
      for (const ref of match[0].matchAll(/(?:SOP\s+)?([A-Z](?:\.\s?\d+)+)/g)) {
        pieces.push(match[0].slice(start, ref.index), make(ref[0], sopCode(ref[1])));
        start = ref.index + ref[0].length;
      }
    } else pieces.push(make(match[0], sopCode(match[1])));
    last = match.index + match[0].length;
  }
  return [...pieces, text.slice(last)];
}

export function linkRefs(root, make = sopButton, pattern = SOP_REF) {
  if (root.nodeType === Node.TEXT_NODE && root.parentElement?.closest(SKIP)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const found = root.nodeType === Node.TEXT_NODE && root.data.search(pattern) >= 0 ? [root] : [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.data.search(pattern) >= 0) found.push(node);
  for (const node of found) {
    const pieces = [];
    let last = 0;
    for (const match of node.data.matchAll(PAREN_REF)) {
      pieces.push(...referencePieces(node.data.slice(last, match.index), make, pattern));
      const refs = referencePieces(match[0], make, pattern);
      if (refs.some((piece) => piece instanceof Node)) {
        const group = document.createElement("span");
        group.className = "sop-ref";
        group.append(...refs);
        pieces.push(group);
      } else pieces.push(...refs);
      last = match.index + match[0].length;
    }
    pieces.push(...referencePieces(node.data.slice(last), make, pattern));
    if (pieces.some((piece) => piece instanceof Node)) node.replaceWith(...pieces);
  }
}

export function installSopRefs(root, enabled) {
  const observer = new MutationObserver((changes) => {
    if (!enabled()) return;
    for (const change of changes) {
      for (const node of change.type === "characterData" ? [change.target] : change.addedNodes) {
        if (node.isConnected && node.textContent?.includes("SOP")) linkRefs(node);
      }
    }
  });
  observer.observe(root, { childList: true, characterData: true, subtree: true });
}
