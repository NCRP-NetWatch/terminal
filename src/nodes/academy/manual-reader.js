import { button, classify, compose, element, marking, orEmpty, part } from "../../ui/dom.js";
import { rail } from "../../ui/rails.js";
import { keepRecord, placeChanged } from "../../ui/navigation.js";
import { plural } from "../../rules/format.js";

const SNIPPET = 160;
const wordsOf = (query) => query.toLowerCase().split(/\s+/).filter((word) => word.length > 1);
const heading = (title) => Object.assign(element("h3", "manual-title", title), { tabIndex: -1 });
const slugOf = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const readerKey = ({ id, manual, title }) => manual ? `${manual.id}/${slugOf(title)}` : String(id);
const allTasks = (manuals) => manuals.flatMap((manual) => manual.tasks);

function marked(text, words) {
  const line = element("p");
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  line.append(...text.split(pattern).filter(Boolean).map((piece) => words.includes(piece.toLowerCase()) ? element("mark", "", piece) : piece));
  return line;
}

function snippet(text, words) {
  const at = Math.max(0, Math.min(...words.map((word) => text.toLowerCase().indexOf(word)).filter((index) => index >= 0)));
  const from = at < SNIPPET / 2 ? 0 : text.indexOf(" ", at - SNIPPET / 2) + 1;
  const more = from + SNIPPET < text.length;
  const to = more ? text.lastIndexOf(" ", from + SNIPPET) : text.length;
  return `${from ? "… " : ""}${text.slice(from, to)}${more ? " …" : ""}`;
}

export function createReader({ rootEl, missing, groupName, footer, open }) {
  const searchEl = part(rootEl, "search");
  const overviewEl = part(rootEl, "overview");
  const bodyEl = part(rootEl, "manual");
  let notice = "Loading…";
  let manuals = [];
  let place = null;
  let searchId;

  const manualAt = () => manuals.find((manual) => String(manual.id) === place?.split("/")[0]);
  const taskAt = (manual) => manual.tasks.find((task) => readerKey(task) === place);
  const focus = () => bodyEl.querySelector(".manual-title")?.focus({ preventScroll: true });

  function select(key) {
    clearTimeout(searchId);
    searchEl.value = "";
    place = key;
  }

  function record() {
    const manual = place && manualAt();
    return place && { key: place, label: manual ? (taskAt(manual) ?? manual).title : "" };
  }

  function go(entry) {
    if (!place) return open(readerKey(entry));
    select(readerKey(entry));
    draw();
    placeChanged();
    if (bodyEl.getBoundingClientRect().top < parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)) bodyEl.scrollIntoView({ block: "start", behavior: "instant" });
    focus();
  }

  const taskButton = (task, className) => button(task.title, () => go(task), className);
  const taskList = (tasks, className) => compose("ul", className, ...tasks.map((task) => compose("li", "", taskButton(task, "link-button"))));

  function overview() {
    const groups = Map.groupBy(manuals, (manual) => manual.group);
    return [...groups].map(([group, list]) => compose("section", "manual-group",
      element("h3", "block-heading", groupName(group)),
      compose("div", "manual-cards", ...list.map((manual) => compose("article", "panel manual-card",
        compose("header", "", element("h4", "", button(manual.title, () => go(manual), "link-button")), marking(manual.clearance)),
        manual.description && element("p", "form-note", manual.description),
        taskList(manual.tasks))))));
  }

  function results(words) {
    const found = allTasks(manuals).map((task) => {
      const title = task.title.toLowerCase();
      const every = (text) => words.every((word) => text.includes(word));
      return { task, score: every(`${title} ${task.text.toLowerCase()}`) ? 1 + words.filter((word) => title.includes(word)).length : 0 };
    }).filter(({ score }) => score).sort((a, b) => b.score - a.score);
    return [
      element("p", "data-label", found.length ? plural(found.length, "task") : "No task matches. Try another word."),
      compose("ul", "manual-results", ...found.map(({ task }) => compose("li", "", taskButton(task, "link-button"), element("span", "data-label", task.manual.title), marked(snippet(task.text, words), words))))
    ];
  }

  function contents(open, current) {
    const groups = Map.groupBy(manuals, (manual) => manual.group);
    const linkTo = (entry) => {
      const link = button(entry.title, () => go(entry));
      if (entry === current) link.setAttribute("aria-current", "true");
      return link;
    };
    const nav = compose("nav", "manual-contents", ...[...groups].flatMap(([group, list]) => [
      element("span", "data-label", groupName(group)),
      ...list.map((manual) => manual === open ? compose("div", "manual-open", linkTo(manual), ...manual.tasks.map(linkTo)) : linkTo(manual))
    ]));
    nav.setAttribute("aria-label", "Contents");
    return rail({ key: "manuals-contents", label: "contents" }, "manual-rail", nav);
  }

  function turnTo(label, task, className) {
    const node = button("", () => go(task), className);
    node.append(element("small", "", label), element("span", "", task.title));
    return node;
  }

  function page(manual) {
    const task = taskAt(manual);
    const tasks = allTasks(manuals);
    const at = tasks.indexOf(task);
    const previous = tasks[at - 1];
    const next = tasks[at + 1];
    const nextLabel = next?.manual === manual ? "Next" : `Next manual: ${next?.manual.title}`;
    const article = task
      ? compose("article", "prose manual-page", button(manual.title, () => go(manual), "link-button manual-up"), heading(task.title), ...task.blocks)
      : compose("article", "prose manual-page", heading(manual.title), ...manual.blocks, compose("ol", "manual-index", ...manual.tasks.map((entry) => compose("li", "", taskButton(entry, "link-button"), entry.who && element("span", "data-label", entry.who)))));
    if (task) article.append(compose("nav", "manual-turn", previous && turnTo("Previous", previous), next && turnTo(nextLabel, next, "manual-forward")));
    article.append(footer(manual));
    return compose("div", "manual-layout", contents(manual, task ?? manual), article);
  }

  function draw() {
    const words = wordsOf(searchEl.value);
    const manual = manualAt();
    classify(rootEl, words.length ? null : manual?.clearance);
    overviewEl.hidden = !words.length && !manual;
    bodyEl.replaceChildren(...(!manuals.length ? orEmpty([], notice) : words.length ? results(words) : manual ? [page(manual)] : overview()));
  }

  searchEl.addEventListener("input", () => {
    clearTimeout(searchId);
    searchId = setTimeout(draw, 120);
  });
  overviewEl.addEventListener("click", () => {
    select(null);
    draw();
    placeChanged();
  });
  keepRecord(rootEl, { record, select, focus });

  return {
    draw,
    update(next) {
      manuals = next;
      notice = missing;
      draw();
    },
    reset() {
      clearTimeout(searchId);
      manuals = [];
      place = null;
      searchEl.value = "";
      notice = "Loading…";
      draw();
    }
  };
}
