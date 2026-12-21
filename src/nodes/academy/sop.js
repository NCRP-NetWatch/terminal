import { button, classify, compose, element, part, statList } from "../../ui/dom.js";
import { markdownDownload, renderMarkdown } from "../../ui/markdown.js";
import { linkRefs, sopButton, sopCode } from "../../ui/refs.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { plainText } from "../../rules/markdown.js";
import { formatCount, plural } from "../../rules/format.js";
import { NODES } from "../../access.js";

export const SOP_ID = 1;
const PART = /^([A-Z])\.\s+(.+)$/;
const SECTION = /^([A-Z]\.\s?\d+(?:\.\d+)*)\s*(?:[-–—:]\s*)?(.+)$/;
const CODE = /\b([A-Z]\.\d+(?:\.\d+)*)\b/g;
const LISTED_DEPTH = 2;
const READING_LINE = 80;
const WORDS_PER_MINUTE = 200;
const levelOf = (node) => Number(node?.dataset.level ?? 0);
const isContents = (node) => /^[OU]L$/.test(node.tagName) && /^[A-Z]\.\s/.test(node.querySelector("li")?.textContent.trim() ?? "");

function withoutContents(cover) {
  const at = cover.findIndex(isContents);
  let from = at;
  while (from > 0 && (levelOf(cover[from - 1]) || cover[from - 1].tagName === "HR")) from -= 1;
  const kept = at < 0 ? cover : [...cover.slice(0, from), ...cover.slice(at + 1)];
  while (kept.at(-1)?.tagName === "HR") kept.pop();
  return kept;
}

function structure(source) {
  const nodes = [...renderMarkdown(source, 2).children];
  const partLevel = levelOf(nodes.find((node) => levelOf(node) && PART.test(node.textContent.trim())));
  const cover = [];
  const parts = [];
  let current;
  let section;
  for (const node of nodes) {
    const level = levelOf(node);
    const text = node.textContent.trim();
    const isPart = level && level === partLevel && PART.exec(text);
    const isSection = current && level && SECTION.exec(text);
    if (isPart) {
      parts.push(current = { code: isPart[1], title: isPart[2], blocks: [], sections: [] });
      section = undefined;
    } else if (isSection) {
      const code = sopCode(isSection[1]);
      current.sections.push(section = { code, title: isSection[2], depth: code.split(".").length - 1, blocks: [] });
    }
    else (section ?? current ?? { blocks: cover }).blocks.push(node);
  }
  return { cover: withoutContents(cover), parts };
}

export function createSop({ documents, rootEl, getAccess, canManage, onEdit, openNode }) {
  const manualEl = part(rootEl, "manual");
  const statsEl = part(rootEl, "stats");
  let doc;
  let entries = [];
  let matches = [];
  let at = -1;
  let pending;
  let spy;
  let searchId;
  let lastQuery;
  let drawn = false;
  const showLoading = () => manualEl.replaceChildren(element("p", "panel intro", "Loading…"));

  const highlight = (name, ranges) => globalThis.CSS?.highlights?.set(name, new Highlight(...ranges));
  const flash = (el) => {
    el.removeAttribute("data-flash");
    void el.offsetWidth;
    el.setAttribute("data-flash", "");
  };

  function jump(entry, focus = true) {
    entry.el.scrollIntoView({ block: "start" });
    flash(entry.el);
    if (focus) entry.el.querySelector(".sop-heading").focus({ preventScroll: true });
  }

  function reveal(code) {
    if (!entries.length || rootEl.hidden) return void (pending = code);
    pending = undefined;
    for (let key = code; key; key = key.replace(/\.?[^.]*$/, "")) {
      const entry = entries.find((item) => item.code === key);
      if (entry) return jump(entry);
    }
  }

  function setActive(el) {
    const found = entries.find((entry) => entry.el === el);
    const active = found?.link ? found : found?.owner;
    for (const entry of entries) entry.link?.setAttribute("aria-current", String(entry === active));
    const link = active?.link;
    const toc = link?.parentElement.closest(".sop-toc");
    if (!toc) return;
    const top = link.offsetTop;
    if (top < toc.scrollTop || top > toc.scrollTop + toc.clientHeight - link.offsetHeight) toc.scrollTop = top - toc.clientHeight / 3;
  }

  function search(query, countEl) {
    const needle = query.trim().toLowerCase();
    lastQuery = query;
    matches = [];
    at = -1;
    if (needle.length > 1) {
      const walker = document.createTreeWalker(manualEl.querySelector(".sop-manual"), NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.data.toLowerCase();
        for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + needle.length)) {
          const range = new Range();
          range.setStart(node, index);
          range.setEnd(node, index + needle.length);
          matches.push(range);
        }
      }
    }
    highlight("sop-match", matches);
    highlight("sop-current", []);
    for (const entry of entries.filter((item) => item.link)) {
      const owned = entries.filter((item) => item === entry || item.owner === entry).map((item) => item.el);
      const hits = needle.length > 1 ? matches.filter((range) => owned.some((el) => el.contains(range.startContainer))).length : 0;
      entry.hits.textContent = hits ? formatCount(hits) : "";
      entry.link.toggleAttribute("data-miss", needle.length > 1 && !hits);
    }
    countEl.textContent = needle.length > 1 ? (matches.length ? plural(matches.length, "match", "matches") : "No matches") : "";
  }

  function step(direction, countEl) {
    if (!matches.length) return;
    at = at < 0 && direction < 0 ? matches.length - 1 : (at + direction + matches.length) % matches.length;
    highlight("sop-current", [matches[at]]);
    matches[at].startContainer.parentElement.scrollIntoView({ block: "center" });
    countEl.textContent = `${formatCount(at + 1)} of ${formatCount(matches.length)}`;
  }

  function tocLink(entry, code, title, depth) {
    entry.hits = element("small");
    entry.link = button("", () => jump(entry));
    entry.link.dataset.depth = depth;
    entry.link.append(element("b", "", code), element("span", "", title), entry.hits);
    entries.push(entry);
    return entry.link;
  }

  function sectionOf(item) {
    const heading = Object.assign(element(["h4", "h5"][item.depth - 1] ?? "h6", "sop-heading"), { tabIndex: -1 });
    heading.append(element("span", "sop-code", item.code), element("span", "", item.title));
    const el = compose("section", "sop-section", heading, ...item.blocks);
    el.dataset.depth = Math.min(item.depth, 3);
    return { code: item.code, el };
  }

  function linkNodes(article) {
    const open = new Map(getAccess().nodes.map((node) => [node.label, node.id]));
    for (const code of article.querySelectorAll("code")) {
      const id = open.get(code.textContent.trim());
      if (!id) continue;
      const link = button("", () => openNode(id), "link-button");
      link.title = `Open ${NODES.find((node) => node.id === id).title}`;
      code.replaceWith(link);
      link.append(code);
    }
  }

  function clearSearch() {
    clearTimeout(searchId);
    matches = [];
    lastQuery = undefined;
    at = -1;
    highlight("sop-match", []);
    highlight("sop-current", []);
  }

  function draw() {
    spy?.disconnect();
    clearSearch();
    entries = [];
    if (!doc) {
      statsEl.replaceChildren();
      return manualEl.replaceChildren(element("p", "panel intro", "The Standard Operating Procedures are not on file."));
    }
    const { cover, parts } = structure(doc.body);
    const toc = compose("nav", "sop-toc", ...parts.flatMap((item) => {
      const entry = { code: item.code, el: compose("section", "sop-part", compose("header", "sop-part-head", element("span", "sop-letter", item.code), Object.assign(element("h3", "sop-heading", item.title), { tabIndex: -1 })), ...item.blocks) };
      const link = tocLink(entry, item.code, item.title, 0);
      let owner;
      const children = item.sections.flatMap((child) => {
        const sub = sectionOf(child);
        entry.el.append(sub.el);
        if (child.depth > LISTED_DEPTH) {
          entries.push(Object.assign(sub, { owner }));
          return [];
        }
        owner = sub;
        return [tocLink(sub, child.code, child.title, child.depth)];
      });
      entry.el.dataset.part = item.code;
      return [link, ...children];
    }));
    toc.setAttribute("aria-label", "Contents");
    const article = compose("article", "prose sop-manual", cover.length && compose("header", "sop-cover", ...cover), ...entries.filter((entry) => entry.el.dataset.part).map((entry) => entry.el));
    article.setAttribute("aria-label", doc.title);
    const known = new Set(entries.map((entry) => entry.code));
    linkRefs(article, (label, code) => known.has(code) ? sopButton(label, code) : label, CODE);
    linkNodes(article);

    const countEl = element("span", "data-label");
    const searchEl = Object.assign(element("input", "field-search"), { type: "search", name: "sop_search", autocomplete: "off", placeholder: "Search the SOP…" });
    searchEl.setAttribute("aria-label", "Search the Standard Operating Procedures");
    searchEl.addEventListener("input", () => {
      clearTimeout(searchId);
      searchId = setTimeout(() => search(searchEl.value, countEl), 120);
    });
    const moveMatch = (direction) => {
      clearTimeout(searchId);
      if (lastQuery !== searchEl.value) search(searchEl.value, countEl);
      step(direction, countEl);
    };
    searchEl.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      moveMatch(event.shiftKey ? -1 : 1);
    });
    const finder = compose("div", "sop-find", searchEl, compose("div", "sop-find-row", countEl, button("Previous", () => moveMatch(-1)), button("Next", () => moveMatch(1))));
    const tools = compose("div", "sop-tools", markdownDownload(() => documents.source(doc, getAccess()), "standard-operating-procedures"), canManage() && button("Edit", () => onEdit(doc)), element("span", "data-label", `Revised ${getWorldDateLabel(doc.updated_at)}`));
    manualEl.replaceChildren(compose("div", "sop", compose("aside", "sop-rail", finder, toc, tools), article));

    const words = plainText(doc.body).split(/\s+/).filter(Boolean).length;
    statList([{ label: "Parts", value: formatCount(parts.length) }, { label: "Sections", value: formatCount(parts.reduce((total, item) => total + item.sections.length, 0)) }, { label: "Reading time", value: `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min` }], statsEl);
    classify(rootEl, getAccess().classification(doc.classification));
    if (!rootEl.hidden) watch();
    if (pending && !rootEl.hidden) reveal(pending);
  }

  function watch() {
    spy?.disconnect();
    const header = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const line = header + READING_LINE;
    const pick = () => {
      const past = entries.filter((entry) => entry.el.querySelector(".sop-heading").getBoundingClientRect().top <= line);
      if (entries.length) setActive((past.at(-1) ?? entries[0]).el);
    };
    spy = new IntersectionObserver(pick, { rootMargin: `-${header}px 0px 0px 0px` });
    for (const entry of entries) spy.observe(entry.el.querySelector(".sop-heading"));
  }

  showLoading();

  return {
    update(next) {
      if (drawn && next?.id === doc?.id && next?.updated_at === doc?.updated_at) return;
      doc = next;
      drawn = true;
      draw();
    },
    show() {
      if (doc) classify(rootEl, getAccess().classification(doc.classification));
      const input = manualEl.querySelector('[name="sop_search"]');
      if (input && input.value !== (lastQuery ?? "")) input.dispatchEvent(new Event("input"));
      else {
        highlight("sop-match", matches);
        highlight("sop-current", matches[at] ? [matches[at]] : []);
      }
      watch();
      if (pending) requestAnimationFrame(() => reveal(pending));
    },
    hide() {
      clearTimeout(searchId);
      spy?.disconnect();
      highlight("sop-match", []);
      highlight("sop-current", []);
    },
    reset() {
      clearSearch();
      doc = undefined;
      drawn = false;
      pending = undefined;
      spy?.disconnect();
      entries = [];
      showLoading();
      statsEl.replaceChildren();
    },
    popup(code) {
      if (!doc || !entries.some((entry) => entry.code === code)) return null;
      const article = element("article", "prose");
      const { cover, parts } = structure(doc.body);
      article.append(...cover);
      let target;
      for (const part of parts) {
        const heading = element("h3", "sop-heading", `${part.code}. ${part.title}`);
        article.append(heading, ...part.blocks);
        if (part.code === code) target = heading;
        for (const item of part.sections) {
          const section = sectionOf(item);
          article.append(section.el);
          if (item.code === code) target = section.el;
        }
      }
      const known = new Set(entries.map((entry) => entry.code));
      linkRefs(article, (label, ref) => known.has(ref) ? sopButton(label, ref) : label, CODE);
      return { content: article, target, clearance: getAccess().classification(doc.classification) };
    },
    reveal
  };
}
