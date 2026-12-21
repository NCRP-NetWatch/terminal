import { createControl } from "../../ui/fields.js";
import { actionBar, blockHeading, codedPick, compose, countStrip, element, linkButton, part, statusLine } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { textMatcher } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { getWorldDateLabel } from "../../rules/dates.js";

const stages = ["All reviews", "Awaiting findings", "Awaiting decision", "Decision on file"];
const sections = [["intake", "Allegation"], ["review", "Findings"], ["decision", "Decisions"]];
const stageOf = (file) => file.decision.length ? 3 : file.review.length ? 2 : 1;

export function createOversight({ rootEl, paperwork, openCase, personnel, entries, openEntry }) {
  const picker = createPicker({ keyOf: (file) => file.row.id, onPick: show });
  const search = part(rootEl, "search");
  const stage = createControl({ name: "review_stage", type: "select", options: stages.map((label, i) => ({ label, value: String(i) })) }, { label: "Review stage" });
  search.after(stage);
  const detail = part(rootEl, "detail");
  const actions = (flow, ctx = {}) => paperwork.allowed(flow).map((t) => [paperwork.draftLabel(t, ctx), () => paperwork.start(t, ctx)]);
  let selected;

  function show(file) {
    detail.replaceChildren();
    detail.hidden = !file;
    if (!file || rootEl.closest("[hidden]")) return;
    const { row } = file;
    const ctx = { id: row.id, parent: row.id, parentMark: row.parent_mark, label: row.context + " · " + paperCode(row.id) };
    const member = personnel(row.subject);
    const message = statusLine();
    const tools = [];
    if (member) tools.push([member.label, member.open]);
    if (row.case_id) tools.push(["Open supporting case", () => openCase(row.case_id).catch((error) => { message.textContent = error.message; })]);
    const list = element("div", "stack review-index");
    const page = element("article", "stack paper-record");
    const picks = new Map();
    const select = (record) => {
      selected = record.id;
      for (const [id, pick] of picks) pick.setAttribute("aria-pressed", String(id === selected));
      void paperwork.display(record, page, false);
    };
    for (const [flow, label] of sections) {
      list.append(blockHeading(label.toUpperCase(), ...(flow === "intake" ? [] : actions(flow, ctx))));
      if (!file[flow].length) list.append(element("p", "data-label", "None filed."));
      for (const record of file[flow]) {
        const pick = codedPick({ title: record.title, code: paperCode(record.id), detail: record.author.name + " · " + getWorldDateLabel(record.created_at) });
        pick.addEventListener("click", () => select(record));
        picks.set(record.id, pick);
        list.append(pick);
      }
    }
    const register = entries(row.subject);
    if (register.length) {
      list.append(blockHeading("MEMBER’S REGISTER ENTRIES"));
      for (const entry of register) {
        const title = getWorldDateLabel(entry.effective_at) + " · " + entry.title;
        list.append(linkButton(title, "Open register entry " + title, () => openEntry(entry)));
      }
    }
    detail.append(compose("header", "review-head", element("h3", "node-title", row.context),
      element("strong", "data-label", stages[stageOf(file)])), paperwork.overview(row),
      ...actionBar(tools), message, compose("div", "review-file", list, page));
    select(file.all.find((item) => item.id === selected) ?? row);
  }

  function render() {
    const matches = textMatcher(search.value);
    const records = paperwork.records();
    const linked = Map.groupBy(records.filter((r) => r.workflow === "review" || r.workflow === "decision"), (r) => Number(r.parent_id ?? r.origin));
    const files = records.filter((r) => r.workflow === "intake").map((row) => {
      const children = linked.get(row.id) ?? [];
      return { row, intake: [row], review: children.filter((r) => r.workflow === "review"),
        decision: children.filter((r) => r.workflow === "decision"), all: [row, ...children] };
    });
    const groups = stages.slice(1).map((label, i) => ({ label, rows: files.filter((file) => stageOf(file) === i + 1 &&
      file.all.some((r) => matches([r.context, paperCode(r.id), r.author.name, r.title]))) }));
    countStrip(groups.map((group) => [group.label, group.rows.length]), part(rootEl, "stats"));
    part(rootEl, "actions").replaceChildren(...actionBar(actions("intake")));
    picker.drawList(part(rootEl, "list"), { groups: groups.filter((g, i) => g.rows.length && (!Number(stage.value) || i + 1 === Number(stage.value))),
      entry: ({ row }) => codedPick({ title: row.context, code: paperCode(row.id), detail: [row.author.name, getWorldDateLabel(row.created_at)].join(" · ") }),
      emptyText: paperwork.notice() || "No matching reviews." });
  }

  stage.addEventListener("change", render);
  search.addEventListener("input", render);
  paperwork.listen(render);
  return {
    render,
    reveal(id, documentId) {
      search.value = "";
      stage.value = "0";
      picker.select(id);
      selected = documentId;
      render();
    },
    reset() { selected = null; stage.value = "0"; search.value = ""; picker.select(null); render(); }
  };
}
