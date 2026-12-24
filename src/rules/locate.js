import { foldText } from "./format.js";

const wordsOf = (query) => foldText(query).split(/\s+/).filter(Boolean);

export function rank(rows, query) {
  const words = wordsOf(query);
  const whole = words.join(" ");
  return rows.map((row) => {
    const title = foldText(row.title);
    const code = foldText(row.code ?? "");
    const text = [title, code, ...[row.detail, ...(row.words ?? [])].map((value) => foldText(value ?? ""))].join(" ");
    if (!words.every((word) => text.includes(word))) return { row, score: 0 };
    return { row, score: title === whole || code === whole ? 4 : title.startsWith(whole) ? 3 : words.every((word) => title.includes(word) || code.includes(word)) ? 2 : 1 };
  }).filter(({ score }) => score).sort((a, b) => b.score - a.score);
}
