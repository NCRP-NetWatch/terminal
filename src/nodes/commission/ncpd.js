import { writer } from "../../db.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { createPersonnelRoster } from "../../ui/personnel-roster.js";
import { createCases } from "../../ui/cases.js";
import { createMemoranda } from "./memoranda.js";
import { createTraining } from "./training.js";
import { createBadge } from "./badge.js";

export function createNcpd({ sections, openRecord, dialog, images, rpc, getAccess, can, sees, text, paperwork, personnel }) {
  let codes = createCodeBook();
  let memos;
  let loadId = 0;

  const getCodes = () => codes;
  const titles = (person) => codes.all("ncpd_title").filter((title) => !title.retired || title.label === person.title).map(({ label }) => label);
  const isAwaited = (memo) => memo.status === codes.list("memo_status")[0]?.value && getAccess().ncpdRanks.includes(memo.filer_rank);
  const awaiting = () => can("ncpd.manage") ? memos?.filter(isAwaited).length : 0;

  async function refresh() {
    const id = ++loadId;
    const [data, caseData] = await Promise.all([rpc("commission_ncpd"), rpc("cases")]);
    if (id !== loadId) return;
    codes = createCodeBook(data.codes);
    memos = data.memos;
    await cases.setData(caseData);
    if (id !== loadId) return;
    memoranda.setData(data.memos);
    training.setData(data.shifts, data.liaisons);
  }

  const write = writer(rpc, refresh);
  const openCase = (id) => openRecord(id, "commission", "joint");
  const context = { dialog, can, sees, text, getAccess, getCodes, write };
  const memoranda = createMemoranda({ ...context, rootEl: sections.memoranda, linkedCase: (id) => cases.all().some((row) => row.joint && row.id === id) && (() => openCase(id)) });
  const cases = createCases({ ...context, paperwork, rootEl: sections.joint, images, personnel, joint: true, openCase, linkedMemo: (id) => memos?.some((m) => m.id === id) && (() => openRecord(id, "commission", "memoranda")) });
  const training = createTraining({ ...context, rootEl: sections.training });
  const roster = createPersonnelRoster({ rootEl: sections.roster, personnel, rpc, getAccess, ncpd: true, ranks: () => getAccess().assignableRanks.filter((rank) => getAccess().ncpdRanks.includes(rank)), titles });
  const badge = createBadge({ rootEl: sections.badge, getAccess });

  return {
    pages: { memoranda, joint: cases, training, roster: {}, badge },
    awaiting,
    memos: () => memos ?? [],
    assignments: (id) => can("ncpd.view") ? [{ heading: "TRAINING SHIFTS", notes: training.assignments(id), open: training.responsibilities(id) }] : [],
    awaited: () => can("ncpd.manage") ? memos?.filter(isAwaited) ?? [] : [],
    load: () => Promise.all([can("ncpd.view") && refresh(), sees("ncpd.manage") && roster.load()]),
    reset() {
      loadId++;
      codes = createCodeBook();
      memos = undefined;
      memoranda.reset();
      training.reset();
      cases.reset();
      roster.reset();
      badge.reset();
    }
  };
}
