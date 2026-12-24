import { TRANSFERRED } from "./cases.js";
import { olderThan } from "./dates.js";
import { textMatcher } from "./format.js";
import { createCodeBook, disciplineLabels, provenanceOf } from "./watchtower.js";

export const BOARD = "board";
export const DOCUMENT = "document";
export const DIRECTIVE = "DIRECTIVE";
export const GENERAL = "WARREN";
export const MESSAGE = "MESSAGE";
export const NOTICE = "NOTICE";
export const MEMBER = "MEMBER";
export const SYNTHESIS = "ALL_SOURCE";
export const COMPARTMENT = Object.freeze({ PROGRAM: "PROGRAM", COMMAND: "COMMAND" });
export const VIEWS = Object.freeze({ ALL: "", MINE: "mine" });
const STATUS = "STATUS";
const QUIET_DAYS = 14;
const EMPTY = Object.freeze({ kinds: [], codes: [], programs: [], records: [], moved: [], board: [], recent: [], tasks: [], people: [] });

export const scopeId = (value) => Number(value) || null;
export const clearedFor = (person, program) => person.command || !program || person.programs.some(({ id }) => id === program);
export const holds = ({ programs }, can, need, program) => program ? Boolean(programs.get(program)?.[`can_${need}`]) : can(need === "write" ? "warren.write" : "warren.control");

export function mayFile(data, can, kind, program, type) {
  const { control, program: owned } = data.kinds.get(kind)?.spec ?? { program: true };
  if (program ? data.programs.get(program).retired_at : owned) return false;
  if (control) return can("warren.control");
  return holds(data, can, "write", program) || Boolean(data.opens?.[kind] && (!type || data.opens[kind].includes(type)));
}

export const scopesFor = (data, can, kind) => [...data.programs.keys(), null].filter((program) => mayFile(data, can, kind, program));
export const typesFor = ({ codes, programs }, kind, program, keep) => codes.list(`${kind}_type`, keep).filter(({ value }) => {
  const { authority } = codes.of(`${kind}_type`, value);
  return value === keep || !authority || programs.get(program)?.authorities.includes(authority);
});
export const isNamed = (record, userId) => record.lead === userId || record.team.some((member) => member.user_id === userId);

const tableCell = (value) => String(value).replaceAll("|", "\\|");
export const documentSource = ({ title, body }, facts) => [`# ${title}`, ["| Document control | |", "| --- | --- |", ...facts.map(([term, value]) => `| ${term} | ${tableCell(value)} |`)].join("\n"), body].filter(Boolean).join("\n\n");

export function prepareEntry(entry, codes) {
  const { label, tone } = codes.of("entry", entry.kind);
  const certainty = entry.details.certainty && codes.of("certainty", entry.details.certainty);
  const { reliability, meta } = provenanceOf(entry.details, codes);
  const source = entry.contact && (entry.contact.title ? `Contact: ${entry.contact.title}` : "Contact protected");
  return {
    ...entry,
    label,
    certainty,
    title: [label, (certainty ?? reliability)?.label].filter(Boolean).join(" · "),
    tone: (certainty ? certainty.tone : tone) ?? (entry.kind === STATUS ? "log" : undefined),
    meta: [entry.restricted && "Restricted", source, ...meta].filter(Boolean).join(" · ")
  };
}

function prepareRecord(row, kinds, codes, programs) {
  const kind = kinds.get(row.kind);
  const closed = kind.spec.closed.includes(row.status);
  return {
    ...row,
    filed: row.borrowed ? "Another program" : programs.get(row.program)?.name ?? GENERAL,
    typeOf: codes.of(`${row.kind}_type`, row.type),
    statusOf: codes.of(`${row.kind}_status`, row.status),
    closed,
    quiet: !closed && !kind.spec.control && olderThan(row.active_at, QUIET_DAYS),
    fields: [...disciplineLabels(codes, row.disciplines), ...row.objectives.map((code) => codes.of("objective", code).label), ...Object.values(row.details)]
  };
}

export function prepareProgram(data) {
  const { kinds: rows, codes: codeRows, programs: programRows, records, board, recent, ...rest } = { ...EMPTY, ...data };
  const codes = createCodeBook(codeRows);
  const kinds = new Map(rows.map((kind) => [kind.key, kind]));
  const programs = new Map(programRows.map((program) => [program.id, program]));
  const prepared = records.map((row) => prepareRecord(row, kinds, codes, programs));
  return {
    ...rest,
    codes,
    kinds,
    programs,
    scoped: programs.size > 1 || prepared.some((record) => record.borrowed || !record.program && !kinds.get(record.kind).spec.control),
    records: prepared,
    byId: new Map(prepared.map((record) => [record.id, record])),
    board: board.map((entry) => prepareEntry(entry, codes)),
    recent: recent.map((entry) => prepareEntry(entry, codes))
  };
}

export function recordFilter(view, query, userId) {
  const matches = textMatcher(query);
  const [name, code] = view.split(":");
  const shown = { program: (record) => record.borrowed ? code === "shared" : String(record.program ?? "") === code, type: (record) => record.type === code, discipline: (record) => record.disciplines.includes(code), [VIEWS.MINE]: (record) => isNamed(record, userId) }[name] ?? (() => true);
  return (record) => shown(record) && matches([record.code, record.title, record.typeOf.label, record.statusOf.label, record.lead_name, record.filed, ...record.team.map((member) => member.agent_name), ...record.fields]);
}

export const movedFilter = (view, query) => {
  const matches = textMatcher(query);
  return (row) => view === VIEWS.ALL && matches([row.code, TRANSFERRED]);
};

export function createVisitLog(getAccess) {
  const key = () => `netwatch:warren-visit:${getAccess().userId}`;
  let since;
  return {
    begin() {
      if (since !== undefined) return;
      try {
        since = Number(localStorage.getItem(key())) || Date.now();
        localStorage.setItem(key(), Date.now());
      } catch {
        since = Date.now();
      }
    },
    isNew: (at, by) => since !== undefined && by !== getAccess().userId && Date.parse(at) > since,
    reset() { since = undefined; }
  };
}
