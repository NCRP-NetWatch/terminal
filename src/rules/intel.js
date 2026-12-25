import { olderThan } from "./dates.js";
import { compareText, foldText } from "./format.js";
import { groupFor } from "./groups.js";
import { CASE_STATUS } from "./cases.js";
import { NOTE_KINDS, isKnownAffiliation, isNetWatch, reportedAffiliation, traceMeta, traceText } from "./watchtower.js";

const CHANGE = /(Name|Affiliation|Role|Status|Street threat|Net threat): (.+?) → (.+?)(?=; |\.(?: |$))/g;
const MERGED = /^Merged target file (.+) \(\d+ traces, status /;
const WANTED = /^(?:(?:Placed on|Taken off) Most Wanted|Most Wanted priority)/;
const changeLines = (changes) => changes.map(({ field, from, to }) => `${field}: ${from} → ${to}`).join("\n");
const HEADLINES = { Affiliation: "Affiliation changed", Role: "Role changed", Status: "Status changed" };
const TURNS = new Set(["REFERRED", "OPENED", "REOPENED", "CLOSED", "FOLDED"]);
const DAY = 86_400_000;
export const RECENT_DAYS = 3;
export const EVENT_KINDS = [{ value: "intel", label: "Intelligence" }, { value: "case", label: "Investigations" }, { value: "person", label: "Individuals" }, { value: "trace", label: "Traces" }];

export const stampOf = (value) => Date.parse(value) || 0;
export const lately = (events) => events.filter(({ at }) => !olderThan(at, RECENT_DAYS));
function changesIn(text) {
  const found = [...text.matchAll(CHANGE)];
  const last = found.at(-1);
  const rest = last ? text.slice(last.index + last[0].length) : "";
  return { changes: found.map(([, field, from, to]) => ({ field, from, to })), reason: rest.startsWith(". ") ? rest.slice(2) : "" };
}

const editsOf = (record) => record.notes.filter(({ kind }) => kind === NOTE_KINDS.EDIT);
const settled = (value) => isKnownAffiliation(value) && value !== "—";
const distinct = (values, except) => [...new Map(values.map((value) => [foldText(value), value])).values()].filter((value) => foldText(value) !== foldText(except));

export const ofInterest = (record) => Boolean(record.role || record.wanted || record.openCases.length);
export const isOpen = (item) => item.status !== CASE_STATUS.CLOSED;
export const aliasesOf = (record) => distinct(editsOf(record).flatMap(({ text }) => [text.match(MERGED)?.[1], ...changesIn(text).changes.filter(({ field }) => field === "Name").map(({ from }) => from)]).filter((name) => name && name !== "—"), record.name);
export const pastAffiliations = (record) => distinct([...editsOf(record).flatMap(({ text }) => changesIn(text).changes.filter(({ field }) => field === "Affiliation").map(({ from }) => from)), ...record.traceNotes.map(reportedAffiliation)].filter(settled), record.affiliation);

export function associatesOf(record, cases) {
  const found = new Map();
  for (const item of cases) for (const subject of item.subjects) {
    if (!subject.target_id || subject.target_id === record.id) continue;
    if (!found.has(subject.target_id)) found.set(subject.target_id, { id: subject.target_id, name: subject.name, cases: [] });
    found.get(subject.target_id).cases.push(item);
  }
  return [...found.values()].sort((a, b) => b.cases.length - a.cases.length || compareText(a.name, b.name));
}

export function unfiledAffiliations(records, groups) {
  const found = new Map();
  for (const { affiliation, personnel } of records) {
    const name = String(affiliation ?? "").replace(/(?:\(\?\)|\?)\s*$/, "").trim();
    const key = foldText(name);
    if (personnel || !settled(name) || isNetWatch(name) || key === "unaffiliated" || groupFor(groups, name)) continue;
    found.set(key, { name: found.get(key)?.name ?? name, count: (found.get(key)?.count ?? 0) + 1 });
  }
  return [...found.values()].sort((a, b) => b.count - a.count || compareText(a.name, b.name));
}

function groupEvents(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const tied = new Set();
  return groups.flatMap((group) => group.notes.flatMap((note) => {
    if (note.withheld) return [];
    const event = { kind: "intel", classification: note.classification, at: note.addedAt, author: note.author, by: note.by, groups: [group], records: [], title: note.title, text: note.text, meta: note.meta, tone: note.tone === "log" ? undefined : note.tone };
    if (note.tone !== "log") return { ...event, written: true };
    if (note.details.document) return { ...event, title: "Assessment revised", text: "" };
    if (note.kind === "RELATION") {
      const other = byId.get(Number(note.details.group));
      const key = [group.id, other?.id].sort().join() + note.addedAt;
      if (tied.has(key)) return [];
      tied.add(key);
      return { ...event, groups: [group, other].filter(Boolean), text: note.text.replace(/^Relation: /, "") };
    }
    if (note.kind !== "EDIT") return { ...event, text: note.text.replace(/^Location (?:recorded|updated|cleared): /, "") };
    const { changes } = changesIn(note.text);
    const threats = changes.filter(({ field }) => /threat/.test(field));
    return threats.length ? { ...event, title: "Threat reassessed", text: changeLines(threats), tone: "warning" } : [];
  }));
}

function recordEvents(record, groups) {
  const group = groupFor(groups, record.affiliation);
  const base = (note) => ({ at: note.addedAt, author: note.author, by: note.by, groups: [group].filter(Boolean), records: [record] });
  const first = record.traceNotes[0];
  return record.notes.filter((note) => !note.withheld).flatMap((note) => {
    if (note.kind === NOTE_KINDS.NOTE) return { ...base(note), classification: note.classification, kind: "intel", title: ["Field note", note.provenance.reliability?.label].filter(Boolean).join(" · "), text: note.text, meta: note.provenance.meta.join(" · "), written: true };
    if (note.kind === NOTE_KINDS.TRACE) {
      const reported = groupFor(groups, reportedAffiliation(note));
      return { ...base(note), groups: [...new Set([group, reported])].filter(Boolean), kind: "trace", title: note === first ? "First trace" : "Trace", text: traceText(note), meta: traceMeta(note), minor: note !== first || !group };
    }
    if (note.kind !== NOTE_KINDS.EDIT) return [];
    if (WANTED.test(note.text)) return { ...base(note), kind: "person", title: "Most Wanted", text: note.text, tone: "danger" };
    const { changes, reason } = changesIn(note.text);
    const kept = changes.filter(({ field, from, to }) => field === "Affiliation" ? settled(from) || settled(to) : HEADLINES[field]);
    if (!kept.length) return [];
    const touched = kept.filter(({ field }) => field === "Affiliation").flatMap(({ from, to }) => [groupFor(groups, from), groupFor(groups, to)]);
    return { ...base(note), groups: [...new Set([group, ...touched])].filter(Boolean), kind: "person", title: kept.length > 1 ? "Record updated" : HEADLINES[kept[0].field], text: [changeLines(kept), reason].filter(Boolean).join("\n") };
  });
}

function caseEvents(item, recordById, groups) {
  const records = item.subjects.map((subject) => recordById.get(subject.target_id)).filter(Boolean);
  const named = item.subjects.map((subject) => groups.find(({ id }) => id === subject.group_id));
  const linked = [...new Set([...named, ...records.map((record) => groupFor(groups, record.affiliation))])].filter(Boolean);
  return item.notes.filter((note) => !note.withheld && (!note.logged || TURNS.has(note.kind))).map((note) => {
    const subject = item.subjects.find(({ id }) => id === Number(note.details.subject));
    return { kind: "case", classification: note.classification, at: note.addedAt, author: note.author, by: note.by, item, groups: linked, records: subject ? [recordById.get(subject.target_id)].filter(Boolean) : records, subject, title: note.title.replace(/^#\d+ · /, ""), text: note.text, meta: note.meta, tone: note.tone === "log" ? undefined : note.tone, written: !note.logged };
  });
}

export function developmentsOf({ groups, records, cases }) {
  const recordById = new Map(records.map((record) => [record.id, record]));
  return [
    ...groupEvents(groups),
    ...records.filter((record) => !record.serving).flatMap((record) => recordEvents(record, groups)),
    ...cases.flatMap((item) => caseEvents(item, recordById, groups))
  ].sort((a, b) => stampOf(b.at) - stampOf(a.at));
}

export const eventFields = (event) => [event.title, event.text, event.meta, event.author, event.item?.code, event.item?.title, ...event.groups.map(({ name }) => name), ...event.records.map(({ name }) => name)];

const storageKey = (userId) => `netwatch:intel-reviewed:${userId}`;
export function createReviewLog(getAccess) {
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(storageKey(getAccess().userId))) ?? {};
    } catch {
      return {};
    }
  };
  const since = (groupId, marks = read()) => Math.max(Date.now() - RECENT_DAYS * DAY, marks.all ?? 0, marks[groupId] ?? 0);
  return {
    since,
    reviewed: () => read().all,
    isNew(event, at) {
      if (event.by && event.by === getAccess().userId) return false;
      const marks = at === undefined && read();
      return stampOf(event.at) > (at ?? Math.max(since("", marks), ...event.groups.map(({ id }) => since(id, marks))));
    },
    mark(groupId = "all") {
      try {
        localStorage.setItem(storageKey(getAccess().userId), JSON.stringify(groupId === "all" ? { all: Date.now() } : { ...read(), [groupId]: Date.now() }));
      } catch (error) {
        console.error(error);
      }
    }
  };
}

const STANCE_LINKS = { ALLIED: "allied", RIVAL: "strained", WAR: "hostile" };
export const stanceLink = (stance) => STANCE_LINKS[stance] ?? "associate";
export const isUnverified = (affiliation) => /\?\)?\s*$/.test(String(affiliation ?? ""));
export const affiliationLink = (affiliation) => isUnverified(affiliation) ? "suspected" : "associate";
export const involvementLink = (involvement) => involvement === "UNVERIFIED" ? "suspected" : "associate";
