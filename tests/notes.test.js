import test from "node:test";
import assert from "node:assert/strict";
import { getVisibleNotes, isLogNote, normalizeNotes, NOTE_KINDS } from "../nodes/notes.js";

test("normalizeNotes accepts arrays, single objects, and legacy strings", () => {
  assert.deepEqual(normalizeNotes(null), []);
  assert.deepEqual(normalizeNotes("Legacy note"), [{ kind: "NOTE", text: "Legacy note", author: "", addedAt: "", details: {} }]);
  assert.deepEqual(normalizeNotes([{ text: " Fled ", author: "Vex, Agent", addedAt: "2026-11-29" }, { text: "  " }]), [
    { kind: "NOTE", text: "Fled", author: "Vex, Agent", addedAt: "2026-11-29", details: {} }
  ]);
});

test("normalizeNotes keeps stored kinds and infers trace entries without one", () => {
  const [stored, inferred, unknown] = normalizeNotes([
    { kind: "EDIT", text: "Record updated. Status: NEUTRAL → HOSTILE." },
    { text: "Trace recorded (+1). Ran to Lizzie's." },
    { kind: "BOGUS", text: "Plain note" }
  ]);
  assert.equal(stored.kind, NOTE_KINDS.EDIT);
  assert.equal(inferred.kind, NOTE_KINDS.TRACE);
  assert.equal(unknown.kind, NOTE_KINDS.NOTE);
});

test("bare trace counters and record edits are log entries; traces with content are not", () => {
  const [bare, withContent, edit, note] = normalizeNotes([
    { kind: "TRACE", text: "Trace recorded (+1)." },
    { kind: "TRACE", text: "Trace recorded (+1). Lied to an Agent." },
    { kind: "EDIT", text: "Record updated. Name: A → B." },
    { kind: "NOTE", text: "Seen with Bargoe." }
  ]);
  assert.equal(isLogNote(bare), true);
  assert.equal(isLogNote(edit), true);
  assert.equal(isLogNote(withContent), false);
  assert.equal(isLogNote(note), false);
});

test("getVisibleNotes hides log entries unless nothing else exists", () => {
  const mixed = normalizeNotes([
    { kind: "TRACE", text: "Trace recorded (+1)." },
    { kind: "NOTE", text: "Seen with Bargoe." },
    { kind: "EDIT", text: "Record updated. Status: A → B." }
  ]);
  assert.deepEqual(getVisibleNotes(mixed).map((note) => note.text), ["Seen with Bargoe."]);

  const logOnly = normalizeNotes([{ kind: "TRACE", text: "Trace recorded (+1)." }]);
  assert.deepEqual(getVisibleNotes(logOnly), logOnly);
});
