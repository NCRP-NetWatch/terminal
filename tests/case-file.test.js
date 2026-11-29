import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNotes, getVisibleNotes } from "../nodes/notes.js";
import { getAssociates, getCaseState, getSanctionHistory, getSanctionTier, getTraceHistory } from "../nodes/watchtower/case-file.js";

const log = normalizeNotes([
  { kind: "TRACE", text: "Trace recorded (+1).", addedAt: "2026-11-20" },
  { kind: "CASE_OPENED", text: "Breach at Arasaka AP", author: "Vex, Senior Agent", addedAt: "2026-11-21", details: { grounds: ["HOSTILE"] } },
  { kind: "ASSOCIATE", text: "Known associate: Bargoe (unverified lead).", details: { name: "Bargoe", confirmed: false } },
  { kind: "ASSOCIATE", text: "Known associate: bargoe (confirmed involvement).", details: { name: "bargoe", confirmed: true } },
  { kind: "ASSOCIATE", text: "Known associate: Lizzie (unverified lead).", details: { name: "Lizzie", confirmed: false } },
  { kind: "SANCTION", text: "Sanction: Fine of 5,000 eddies (trace 2).", details: { sanction: "FINE", amount: 5000 } },
  { kind: "SANCTION", text: "Sanction: Warning (trace 2).", details: { sanction: "WARNING" } },
  { kind: "TRACE", text: "Trace recorded (+1). Fled.", addedAt: "2026-11-25" },
  { kind: "NOTE", text: "Seen near the Gatehouse." }
]);

test("sanction tiers follow SOP E.2", () => {
  assert.deepEqual(getSanctionTier(0).allowed, []);
  assert.deepEqual(getSanctionTier(1).allowed.map((s) => s.value), ["WARNING"]);
  assert.deepEqual(getSanctionTier(2).allowed.map((s) => s.value), ["WARNING", "FINE"]);
  assert.deepEqual(getSanctionTier(7).allowed.map((s) => s.value), ["WARNING", "FINE", "AUDIT_CHAIR"]);
  assert.equal(getSanctionTier(7).tier, "Third or later");
});

test("case state is derived from open and close entries", () => {
  const { current, caseCount } = getCaseState(log);
  assert.equal(caseCount, 1);
  assert.equal(current.open, true);
  assert.equal(current.lead, "Vex, Senior Agent");
  assert.deepEqual(current.grounds, ["HOSTILE"]);

  const closed = getCaseState([...log, ...normalizeNotes([{ kind: "CASE_CLOSED", text: "Referred to Audit Chair", addedAt: "2026-11-28" }])]).current;
  assert.equal(closed.open, false);
  assert.equal(closed.disposition, "Referred to Audit Chair");
  assert.equal(getCaseState([]).current, null);
});

test("the latest entry per associate wins, so leads can be confirmed", () => {
  const { confirmed, unverified } = getAssociates(log);
  assert.deepEqual(confirmed.map((note) => note.details.name), ["bargoe"]);
  assert.deepEqual(unverified.map((note) => note.details.name), ["Lizzie"]);
});

test("sanction and trace history summaries", () => {
  const sanctions = getSanctionHistory(log);
  assert.equal(sanctions.sanctions.length, 2);
  assert.equal(sanctions.fineCount, 1);
  assert.equal(sanctions.fineTotal, 5000);
  assert.deepEqual(getTraceHistory(log), { firstAt: "2026-11-20", lastAt: "2026-11-25" });
});

test("case entries never appear in the standard notes view", () => {
  assert.deepEqual(getVisibleNotes(log).map((note) => note.text), ["Trace recorded (+1). Fled.", "Seen near the Gatehouse."]);
});
