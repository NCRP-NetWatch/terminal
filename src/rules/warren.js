import { TRANSFERRED } from "./cases.js";
import { olderThan } from "./dates.js";
import { textMatcher } from "./format.js";
import { createCodeBook, disciplineLabels, provenanceOf } from "./watchtower.js";

export const BOARD = "board";
export const CHARTER = "document";
export const MESSAGE = "MESSAGE";
export const NOTICE = "NOTICE";
export const MEMBER = "MEMBER";
export const SYNTHESIS = "ALL_SOURCE";
export const COMPARTMENT = Object.freeze({ PROGRAM: "PROGRAM", COMMAND: "COMMAND" });
export const VIEWS = Object.freeze({ ALL: "", MINE: "mine" });
const STATUS = "STATUS";
const QUIET_DAYS = 14;
const EMPTY = Object.freeze({ kinds: [], codes: [], records: [], moved: [], board: [], recent: [], tasks: [], people: [] });

export const mayOpen = ({ opens }, kind, type) => !opens || Boolean(opens[kind] && (!type || opens[kind].includes(type)));
export const isNamed = (record, userId) => record.lead === userId || record.team.some((member) => member.user_id === userId);

const tableCell = (value) => String(value).replaceAll("|", "\\|");
export const charterSource = ({ title, body }, facts) => [`# ${title}`, ["| Document control | |", "| --- | --- |", ...facts.map(([term, value]) => `| ${term} | ${tableCell(value)} |`)].join("\n"), body].filter(Boolean).join("\n\n");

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

function prepareRecord(row, kinds, codes) {
  const kind = kinds.get(row.kind);
  const closed = kind.spec.closed.includes(row.status);
  return {
    ...row,
    typeOf: codes.of(`${row.kind}_type`, row.type),
    statusOf: codes.of(`${row.kind}_status`, row.status),
    closed,
    quiet: !closed && !kind.spec.control && olderThan(row.active_at, QUIET_DAYS),
    fields: [...disciplineLabels(codes, row.disciplines), ...row.objectives.map((code) => codes.of("objective", code).label), ...Object.values(row.details)]
  };
}

export function prepareProgram(data) {
  const { kinds: rows, codes: codeRows, records, board, recent, ...rest } = { ...EMPTY, ...data };
  const codes = createCodeBook(codeRows);
  const kinds = new Map(rows.map((kind) => [kind.key, kind]));
  const prepared = records.map((row) => prepareRecord(row, kinds, codes));
  return {
    ...rest,
    codes,
    kinds,
    records: prepared,
    byId: new Map(prepared.map((record) => [record.id, record])),
    board: board.map((entry) => prepareEntry(entry, codes)),
    recent: recent.map((entry) => prepareEntry(entry, codes))
  };
}

export function recordFilter(view, query, userId) {
  const matches = textMatcher(query);
  const [name, code] = view.split(":");
  const shown = { type: (record) => record.type === code, discipline: (record) => record.disciplines.includes(code), [VIEWS.MINE]: (record) => isNamed(record, userId) }[name] ?? (() => true);
  return (record) => shown(record) && matches([record.code, record.title, record.typeOf.label, record.statusOf.label, record.lead_name, ...record.team.map((member) => member.agent_name), ...record.fields]);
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
