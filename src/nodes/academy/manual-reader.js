import { button, classify, compose, element, marking, part } from "../../ui/dom.js";
import { rail } from "../../ui/rails.js";
import { plural } from "../../rules/format.js";

const SNIPPET = 160;
const wordsOf = (query) => query.toLowerCase().split(/\s+/).filter((word) => word.length > 1);
const heading = (title) => Object.assign(element("h3", "manual-title", title), { tabIndex: -1 });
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

export function createReader({ rootEl, missing, groupName, footer, tools }) {
  const hostEl = part(rootEl, "manual");
  const searchEl = Object.assign(element("input", "field-search"), { type: "search", name: "manuals_search", autocomplete: "off", placeholder: "Search every manual…" });
  searchEl.setAttribute("aria-label", "Search the training manuals");
  const overviewButton = button("All manuals", () => go());
  const toolsEl = element("div", "button-row manual-actions");
  const bodyEl = element("div", "manual-body");
  let manuals = [];
  let place = {};
  let searchId;

  const manualAt = () => manuals.find((manual) => manual.id === place.manual);
  const isAt = (manual, task) => manual.id === place.manual && task?.title === place.task;

  function go(manual, task) {
    clearTimeout(searchId);
    searchEl.value = "";
    place = { manual: manual?.id, task: task?.title };
    draw();
    if (rootEl.hidden) return;
    if (hostEl.getBoundingClientRect().top < parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)) hostEl.scrollIntoView({ block: "start", behavior: "instant" });
    bodyEl.querySelector(".manual-title")?.focus({ preventScroll: true });
  }

  const taskButton = (task, className) => button(task.title, () => go(task.manual, task), className);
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

  function contents() {
    const groups = Map.groupBy(manuals, (manual) => manual.group);
    const linkTo = (manual, task) => {
      const link = button((task ?? manual).title, () => go(manual, task));
      if (isAt(manual, task)) link.setAttribute("aria-current", "true");
      return link;
    };
    const nav = compose("nav", "manual-contents", ...[...groups].flatMap(([group, list]) => [
      element("span", "data-label", groupName(group)),
      ...list.map((manual) => manual.id === place.manual ? compose("div", "manual-open", linkTo(manual), ...manual.tasks.map((task) => linkTo(manual, task))) : linkTo(manual))
    ]));
    nav.setAttribute("aria-label", "Contents");
    return rail({ key: "manuals-contents", label: "contents" }, "manual-rail", nav);
  }

  function turnTo(label, task, className) {
    const node = button("", () => go(task.manual, task), className);
    node.append(element("small", "", label), element("span", "", task.title));
    return node;
  }

  function page(manual) {
    const task = manual.tasks.find((entry) => entry.title === place.task);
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
    return compose("div", "manual-layout", contents(), article);
  }

  function draw() {
    const words = wordsOf(searchEl.value);
    const manual = manualAt();
    classify(rootEl, words.length ? null : manual?.clearance);
    overviewButton.hidden = !words.length && !manual;
    toolsEl.replaceChildren(...tools());
    bodyEl.replaceChildren(...(words.length ? results(words) : manual ? [page(manual)] : overview()));
    if (!manuals.length) bodyEl.replaceChildren(element("p", "panel intro", missing));
  }

  searchEl.addEventListener("input", () => {
    clearTimeout(searchId);
    searchId = setTimeout(draw, 120);
  });
  const showLoading = () => hostEl.replaceChildren(element("p", "panel intro", "Loading…"));
  showLoading();

  return {
    go,
    update(next) {
      manuals = next;
      if (!hostEl.contains(bodyEl)) hostEl.replaceChildren(compose("div", "filter-bar manual-bar", searchEl, overviewButton, toolsEl), bodyEl);
      draw();
    },
    reset() {
      clearTimeout(searchId);
      manuals = [];
      place = {};
      searchEl.value = "";
      showLoading();
    }
  };
}
