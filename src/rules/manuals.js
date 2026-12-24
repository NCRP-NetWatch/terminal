const HEADING = /^ {0,3}#{1,2}[ \t]/;
const FIGURE = /^\\?\[Figure:\s*(.+?)\\?\]\s*$/;
const plain = (value) => value.replace(/\\([^\p{L}\p{N}\s])/gu, "$1").replace(/\s+/g, " ").trim().toLowerCase();

export const hasFigure = (body, caption) => body.split("\n").some((line) => plain(FIGURE.exec(line)?.[1] ?? "") === plain(caption));

export function placeFigure(body, index, caption) {
  const lines = body.trimEnd().split("\n");
  const heads = lines.flatMap((line, at) => HEADING.test(line) ? [at] : []);
  const end = heads[index + 1] ?? lines.length;
  const before = lines.slice(0, end).join("\n").trimEnd();
  return [before, `[Figure: ${caption.trim()}]`, lines.slice(end).join("\n")].filter(Boolean).join("\n\n");
}
