import { createControl } from "../../ui/fields.js";
import { actionBar, blockHeading, codedPick, compose, countStrip, element, part } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { textMatcher } from "../../rules/format.js";
import { paperCode } from "../../rules/paperwork.js";
import { getWorldDateLabel } from "../../rules/dates.js";

export function createOversight({ rootEl, paperwork, openCase }) {
  const picker = createPicker({ keyOf: (row) => row.id, onPick: show });
  const search = part(rootEl, "search");
  const stage = createControl({ name: "review_stage", type: "select", options: ["All reviews", "Awaiting findings", "Awaiting decision", "Decision on file"].map((label, i) => ({ label, value: String(i) })) }, { label: "Review stage" });
  search.after(stage);
  const detail = part(rootEl, "detail");
  const linked = (row) => paperwork.records().filter((entry) => entry.origin === String(row.id) && ["review", "decision"].includes(entry.workflow));
  const status = (row) => {
    const entries = linked(row);
    return entries.some((entry) => entry.workflow === "decision") ? 3 : entries.length ? 2 : 1;
  };
  const actions = (flow, ctx) => paperwork.allowed(flow).map((t) => [t.title, () => paperwork.start(t, ctx)]);

  function show(row) {
    detail.hidden = !row;
    detail.replaceChildren();
    if (!row) return;
    const ctx = { id: row.id, parent: row.id, parentMark: row.parent_mark, label: row.context + " · " + paperCode(row.id) };
    const entries = linked(row);
    detail.append(compose("header", "review-head", element("h3", "node-title", row.context),
      element("strong", "data-label", stage.options[status(row)].text)), paperwork.overview(row),
      ...actionBar([...(row.case_id ? [["Open supporting case", () => void openCase(row.case_id).catch(console.error)]] : []), ...actions("review", ctx), ...actions("decision", ctx)]),
      blockHeading("ALLEGATION"), paperwork.recordPick(row));
    for (const [flow, label] of [["review", "FINDINGS"], ["decision", "DECISIONS"]]) {
      const rows = entries.filter((entry) => entry.workflow === flow);
      detail.append(blockHeading(label), ...(rows.length ? rows.map(paperwork.recordPick) : [element("p", "data-label", "None filed.")]));
    }
  }

  function render() {
    const matches = textMatcher(search.value);
    const rows = paperwork.records().filter((r) => r.workflow === "intake" && matches([r.context, paperCode(r.id), r.author.name]));
    const groups = [1, 2, 3].map((i) => ({ label: stage.options[i].text, rows: rows.filter((r) => status(r) === i) }));
    countStrip(groups.map((group) => [group.label, group.rows.length]), part(rootEl, "stats"));
    part(rootEl, "actions").replaceChildren(...actionBar(actions("intake")));
    picker.drawList(part(rootEl, "list"), { groups: groups.filter((g, i) => g.rows.length && (!Number(stage.value) || i + 1 === Number(stage.value))),
      entry: (row) => codedPick({ title: row.context, code: paperCode(row.id), detail: [row.author.name, getWorldDateLabel(row.created_at)].join(" · ") }),
      emptyText: paperwork.notice() || "No matching reviews." });
  }
  stage.addEventListener("change", render);
  search.addEventListener("input", render);
  paperwork.listen(render);
  return { render, reset() { stage.value = "0"; search.value = ""; picker.select(null); render(); } };
}
