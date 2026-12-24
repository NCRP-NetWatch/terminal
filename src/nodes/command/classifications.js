import { cell, compose, element, fillRows, marking, part, tag } from "../../ui/dom.js";

export function createClassifications({ rootEl, getAccess, can, lists }) {
  const edit = (list, key, { label, tone }) => tag({ label, tone, onClick: () => void lists.edit(list, key), ariaLabel: `Edit ${label}` });

  return {
    render() {
      const { marks } = getAccess();
      const maySet = ({ node, nodes }) => nodes.length > 0 && lists.can("classified") && (can("classifications.manage") || can(`chief.${node}`));
      fillRows(part(rootEl, "levels"), marks.levels.map((level) => compose("tr", "",
        cell(lists.can("classifications") ? edit("classifications", level.key, level) : tag(level)),
        cell(level.meaning)
      )));
      fillRows(part(rootEl, "kinds"), Object.entries(marks.records).filter(([, record]) => !record.program).sort(([, a], [, b]) => a.sort - b.sort).map(([key, record]) => {
        const start = marks.of(record.default) ?? marks.open;
        return compose("tr", "",
          cell(compose("div", "ledger-name", element("strong", "", record.label), element("small", "", marks.groupLabel(record.node)))),
          cell(maySet(record) ? edit("classified", key, start) : marking(start)),
          cell(record.readers ?? "—")
        );
      }));
    }
  };
}
