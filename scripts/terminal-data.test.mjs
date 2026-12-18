import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readHistory } from "../src/db.js";
import { loadOwnBadge, renderBadgeSvg } from "../src/badges/badges.js";

for (const ascending of [true, false]) {
  test(`budget history continues through a capped page with tied timestamps (ascending=${ascending})`, async () => {
    const rows = ["a", "b", "c"].map((id) => ({ id, at: "2026-12-18T01:02:03.000004+00:00" }));
    if (!ascending) rows.reverse();
    const cursors = [];
    const table = {
      select(columns, options) {
        assert.equal(columns, "id,at");
        const keys = [];
        return {
          order(key, direction) {
            assert.equal(direction.ascending, ascending);
            keys.push(key);
            return this;
          },
          then(resolve) {
            assert.deepEqual(keys, ["at", "id"]);
            assert.equal(options.count, "exact");
            resolve({ data: rows.slice(0, 2), count: rows.length });
          },
          or(filter) {
            assert.deepEqual(keys, ["at", "id"]);
            cursors.push(filter);
            return Promise.resolve({ data: rows.slice(2) });
          }
        };
      }
    };
    assert.deepEqual(await readHistory(table, "id,at", "at", ascending), rows);
    const op = ascending ? "gt" : "lt";
    assert.deepEqual(cursors, [`at.${op}.${rows[1].at},and(at.eq.${rows[1].at},id.${op}.b)`]);
  });
}

test("badges keep NODE assignments independent of police titles and fall back to the base insignia", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => new Response(await readFile(new URL(url))));
  const access = { rankKey: "ncpd-command", badgeNodes: [], agentName: "A & B" };
  const normalized = async (record) => (await loadOwnBadge(record)).svgText.replace(/badge-\d+-/g, "");
  const base = await normalized(access);
  assert.match(base, /A &amp; B/);
  assert.equal(await normalized({ ...access, titleKey: "RETIRED_TITLE" }), base);
  assert.notEqual(await normalized({ ...access, titleKey: "CAPTAIN" }), base);
  const assigned = await normalized({ ...access, rankKey: "agent", badgeNodes: ["academy", "academy"], titleKey: "CAPTAIN" });
  assert.equal(assigned.match(/scale\([^)]*\)" fill="none" stroke="#340d11"/g).length, 1);
});

test("empty badge fields clear, numeric zero survives, and long names fit the nameplate", () => {
  const template = '<text text-anchor="middle">[AGENT NAME]</text>';
  for (const [value, expected] of [[null, ""], ["", ""], [0, "0"]]) {
    assert.equal(renderBadgeSvg(template, { "[AGENT NAME]": value }), `<text text-anchor="middle">${expected}</text>`);
  }
  assert.equal(renderBadgeSvg(template), template);
  const name = "W".repeat(80);
  assert.match(renderBadgeSvg(template, { "[AGENT NAME]": name }), new RegExp(`textLength="680"[^>]*>${name}</text>`));
});
