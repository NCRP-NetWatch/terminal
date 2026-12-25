import { formatList } from "./format.js";

const HOLDER = "holder";
const LEVELS = ["unclassified", "confidential", "secret", "top_secret", "compartmented"];
const levelOf = (mark) => mark?.level ?? LEVELS[0];
const listed = (mark) => (mark?.nodes?.length ?? 0) + (mark?.agents?.length ?? 0) > 0;
const strength = (mark) => LEVELS.indexOf(levelOf(mark)) * 2 + (levelOf(mark) === LEVELS[1] && listed(mark) ? 1 : 0);

export const [UNCLASSIFIED, CONFIDENTIAL, SECRET, TOP_SECRET, COMPARTMENTED] = LEVELS;
export const byName = (level) => LEVELS.indexOf(level) >= LEVELS.indexOf(SECRET);
export const listsNodes = (level) => level === CONFIDENTIAL || level === SECRET;

export const protectedEntry = (node) => ({ level: SECRET, nodes: [node] });
export const PROTECTED_NOTE = Object.freeze({ level: CONFIDENTIAL, nodes: ["watchtower"] });

export function createMarks({ levels = [], groups: known = [], records = {}, pages = {} } = {}, text, hostOf) {
  const groups = [...known];
  const levelRow = (key) => levels.find((level) => level.key === key) ?? { key, label: key.toUpperCase() };
  const groupLabel = (key) => groups.find((group) => group.key === key)?.label ?? key.toUpperCase();
  const chiefOf = (key) => groups.find((group) => group.key === key)?.chief;

  function readersOf(mark) {
    const level = levelOf(mark);
    if (level === UNCLASSIFIED || (level === CONFIDENTIAL && !listed(mark))) return text(`classification.readers.${level}`);
    const count = mark.agents?.length ?? 0;
    const places = (mark.nodes ?? []).map(level === SECRET || level === TOP_SECRET ? chiefOf : groupLabel).filter(Boolean);
    const named = count ? [text(`classification.readers.${count === 1 ? "one" : "named"}`, { count })] : [];
    const assigned = byName(level) ? [text("classification.readers.assigned")] : [];
    return text("classification.readers.listed", { readers: formatList([...new Set([...assigned, ...places, ...named])]) });
  }

  function one(mark) {
    const { label, tone } = levelRow(levelOf(mark));
    return { label: [label, (mark?.nodes ?? []).map(groupLabel).join(", ")].filter(Boolean).join(" // "), tone, strength: strength(mark), readers: readersOf(mark) };
  }

  function of(...marks) {
    const held = marks.filter(Boolean);
    const specs = held.filter((mark) => held.length === 1 || strength(mark) > 2).map(one);
    const shown = [...new Map((specs.length ? specs : held.slice(0, 1).map(one)).map((spec) => [spec.label, spec])).values()].sort((a, b) => b.strength - a.strength);
    return shown.length ? { ...shown[0], label: shown.map(({ label }) => label).join(" · "), readers: shown.map(({ readers }) => readers).join(" ") } : null;
  }

  function resolve(type, mark, owner = records[type].node) {
    if (!mark) return null;
    const holder = groups.some(({ key }) => key === owner) ? owner : hostOf(owner);
    const agents = mark.agents ?? [];
    const nodes = listsNodes(mark.level) ? mark.nodes.map((node) => node === HOLDER ? holder : node) : [];
    if (mark.level !== COMPARTMENTED && (byName(mark.level) || nodes.length || agents.length)) nodes.push(holder);
    return { level: mark.level, nodes: groups.map(({ key }) => key).filter((key) => nodes.includes(key)), agents };
  }

  function learn(rows) {
    for (const row of rows) {
      const at = groups.findIndex(({ key }) => key === row.key);
      groups[at < 0 ? groups.length : at] = row;
    }
  }

  return { levels, groups, records, learn, of, resolve, page: (capability) => of(pages[capability]), open: one(null), groupLabel };
}

export const isShare = (from, to) => Boolean(from) && listsNodes(levelOf(from)) && listed(from) && levelOf(from) === levelOf(to) && ["nodes", "agents"].every((list) => from[list].every((key) => to[list].includes(key)));
export const sameMark = (a, b) => levelOf(a) === levelOf(b) && ["nodes", "agents"].every((list) => [...a?.[list] ?? []].sort().join() === [...b?.[list] ?? []].sort().join());
export const strictest = (specs) => specs.filter(Boolean).sort((a, b) => b.strength - a.strength)[0] ?? null;
