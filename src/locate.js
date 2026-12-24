import { button, codedPick, compose, element, groupHead, statusLine, writeTo } from "./ui/dom.js";
import { formatCount } from "./rules/format.js";
import { rank } from "./rules/locate.js";

const SHOWN = 6;
const MIN_LENGTH = 2;

export function createLocate({ dialog, getPages, getForms, getSources, prepare, load }) {
  const searchEl = Object.assign(element("input", "field-search"), { type: "search", name: "locate", autocomplete: "off", placeholder: "Search name, reference, page, form, or action…" });
  const listEl = element("div", "stack locate-results");
  const messageEl = statusLine();
  const say = writeTo(messageEl);
  const rootEl = compose("div", "stack locate", searchEl, messageEl, listEl);
  const expanded = new Set();
  let session = 0;
  let sources = [];
  let waiting = 0;
  let failed = [];
  searchEl.setAttribute("aria-label", "Search the Terminal");

  const picks = () => [...listEl.querySelectorAll(".pick")];

  async function run(open) {
    dialog.close();
    try {
      await open();
    } catch (error) {
      console.error(error);
      show();
      say(error.message);
    }
  }

  function groups() {
    const pages = getPages();
    return [
      { label: "Actions", rows: pages.flatMap((page) => page.actions) },
      { label: "Forms", rows: getForms() },
      { label: "Pages", rows: pages },
      ...sources.map(({ label, rows }) => ({ label, rows: rows ?? [], records: true }))
    ];
  }

  function draw() {
    const query = searchEl.value.trim();
    const found = groups().map((group) => ({ ...group, hits: query ? rank(group.rows, query) : group.records ? [] : group.rows.map((row) => ({ row, score: 0 })) })).filter(({ hits }) => hits.length);
    if (query) found.sort((a, b) => b.hits[0].score - a.hits[0].score);
    listEl.replaceChildren(...found.map(({ label, hits }) => {
      const limit = expanded.has(label) ? hits.length : SHOWN;
      const nodes = hits.slice(0, limit).map(({ row }) => {
        const pick = codedPick(row);
        pick.addEventListener("click", () => void run(row.open));
        return pick;
      });
      return compose("section", "stack", compose("div", "pick-list", groupHead({ label, count: formatCount(hits.length) }, "h3"), ...nodes),
        hits.length > limit && button(`Show all ${formatCount(hits.length)}`, () => { expanded.add(label); draw(); }, "link-button"));
    }));
    if (failed.length) say(`Could not search ${failed.join(", ")}.`);
    else say(waiting && query.length >= MIN_LENGTH ? "Searching records…" : query && !found.length ? "Nothing on file matches." : "");
  }

  function search() {
    if (searchEl.value.trim().length < MIN_LENGTH || sources.length) return;
    const current = session;
    sources = getSources();
    waiting = sources.length;
    for (const source of sources) {
      load(source).then(() => {
        if (current === session) source.rows = source.list();
      }, (error) => {
        console.error(error);
        if (current === session) failed.push(source.label.toLowerCase());
      }).then(() => {
        if (current !== session) return;
        waiting -= 1;
        draw();
      });
    }
  }

  function show() {
    session += 1;
    sources = [];
    failed = [];
    waiting = 0;
    expanded.clear();
    search();
    draw();
    dialog.open({ kicker: "NETWATCH TERMINAL", title: "Locate", blocks: [{ type: "content", content: rootEl }] });
    dialog.settle("Locate");
    searchEl.focus();
    searchEl.select();
    prepare().then(draw, console.error);
  }

  searchEl.addEventListener("input", (event) => {
    event.stopPropagation();
    expanded.clear();
    search();
    draw();
  });
  rootEl.addEventListener("keydown", (event) => {
    const nodes = picks();
    if (event.key === "Enter" && event.target === searchEl) {
      event.preventDefault();
      return nodes[0]?.click();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !nodes.length) return;
    event.preventDefault();
    const at = nodes.indexOf(document.activeElement) + step;
    (at < 0 ? searchEl : nodes[Math.min(at, nodes.length - 1)]).focus();
  });

  return { open: show, close: dialog.close, reset() { session += 1; sources = []; searchEl.value = ""; dialog.close(); listEl.replaceChildren(); } };
}
