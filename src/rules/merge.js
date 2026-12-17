const TABLE_LIMIT = 4000000;
const same = (left, right) => left.length === right.length && left.every((line, index) => line === right[index]);

function matchLines(base, other) {
  const matched = new Int32Array(base.length).fill(-1);
  let start = 0;
  let endBase = base.length;
  let endOther = other.length;
  for (; start < endBase && start < endOther && base[start] === other[start]; start += 1) matched[start] = start;
  for (; endBase > start && endOther > start && base[endBase - 1] === other[endOther - 1]; endBase -= 1, endOther -= 1) matched[endBase - 1] = endOther - 1;
  const rows = endBase - start;
  const width = endOther - start + 1;
  if (!rows || width < 2 || rows * width > TABLE_LIMIT) return matched;
  const table = new Uint32Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row -= 1) for (let col = width - 2; col >= 0; col -= 1) table[row * width + col] = base[start + row] === other[start + col] ? table[(row + 1) * width + col + 1] + 1 : Math.max(table[(row + 1) * width + col], table[row * width + col + 1]);
  for (let row = 0, col = 0; row < rows && col < width - 1;) {
    if (base[start + row] === other[start + col]) matched[start + row++] = start + col++;
    else if (table[(row + 1) * width + col] >= table[row * width + col + 1]) row += 1;
    else col += 1;
  }
  return matched;
}

export function mergeText(base, mine, theirs, mark) {
  const [original, ours, saved] = [base, mine, theirs].map((text) => (text ?? "").replace(/\r\n?/g, "\n").split("\n"));
  const [toOurs, toSaved] = [ours, saved].map((other) => matchLines(original, other));
  const lines = [];
  let clashes = 0;
  const resolve = (was, own, other) => {
    if (same(own, was) || same(own, other)) lines.push(...other);
    else if (same(other, was)) lines.push(...own);
    else if (!was.length) lines.push(...other, ...own);
    else lines.push(...mark(other, own, (clashes += 1)));
  };
  for (let at = 0, from = 0, ownFrom = 0, otherFrom = 0; at <= original.length; at += 1) {
    if (at < original.length && (toOurs[at] < 0 || toSaved[at] < 0)) continue;
    const [ownTo, otherTo] = at < original.length ? [toOurs[at], toSaved[at]] : [ours.length, saved.length];
    resolve(original.slice(from, at), ours.slice(ownFrom, ownTo), saved.slice(otherFrom, otherTo));
    if (at < original.length) lines.push(original[at]);
    [from, ownFrom, otherFrom] = [at + 1, ownTo + 1, otherTo + 1];
  }
  return { text: lines.join("\n"), clashes };
}
