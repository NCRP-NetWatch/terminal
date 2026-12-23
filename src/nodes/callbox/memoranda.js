import { actionBar, blockHeading, codedPick, compose, kickerOf, marking, part, linkButton, sheetHead, tag, writeTo } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { createComposer } from "../../ui/composer.js";
import { timeline } from "../../ui/dialog.js";
import { removalForm } from "../../ui/forms.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, codedTitle, formatCount, groupByChoice, noneShown, textMatcher } from "../../rules/format.js";
import { TIP, caseCode, memoCode as codeOf } from "../../rules/cases.js";
import { documentBlock, documentSheet } from "../../ui/markdown.js";
import { documentField } from "../../rules/markdown.js";
import { classificationField, reclassifyForm } from "../../ui/classification.js";

const LOADING = "Loading memoranda…";
const MEMO = "MEMO";
const memoCode = (memo) => codeOf(memo.id);

export function createMemoranda({ linkedCase, rootEl, dialog, can, getAccess, getCodes, write }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const tipEl = part(rootEl, "tip");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const composer = createComposer();
  const openForm = dialog.formIn(kickerOf(rootEl));
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (memo) => memo.id, onPick: renderMemo });
  const statusOf = (code) => getCodes().of("memo_status", code);
  const kindOf = (code) => getCodes().of("memo_kind", code);
  let memos = [];
  let notice = LOADING;

  const canEdit = (memo) => memo.filed_by === getAccess().userId || can("callbox.manage");
  const canReply = () => can("callbox.view") && !can("oversight");
  const statusTag = (code) => tag(statusOf(code));

  const fields = (memo, kind) => [
    { name: "subject", label: "Subject", maxLength: 120, value: memo?.subject ?? "", required: true, wide: true },
    ...(memo ? [] : [classificationField(getAccess(), "memos")]),
    documentField("body", kind === TIP ? "Tip" : "Memorandum", { value: memo?.body ?? "", required: true })
  ];

  const save = (memo, kind) => async ({ subject, classification = memo?.classification, body }) => {
    let saved;
    return await write("callbox_memo_save", { p_id: memo?.id ?? null, p_subject: subject, p_body: body, p_readers: classification, p_seen: memo?.updated_at ?? null, p_kind: kind }, (id) => {
      saved = id;
      picker.select(id);
    }) ?? say(`${memoCode({ id: saved })} ${memo ? "saved" : "filed"}.`);
  };

  const openMemo = (memo, kind = memo?.kind ?? MEMO) => {
    const noun = kind === TIP ? "tip" : "memo";
    openForm(memo ? memoCode(memo) : `File ${noun}`, { submitLabel: memo ? `Save ${noun}` : `File ${noun}`, fields: fields(memo, kind), run: save(memo, kind) });
  };
  const openReclassify = (memo) => openForm(memoCode(memo), reclassifyForm(getAccess(), "memos", memo, (args) => write("reclassify", args)));
  const openRemove = (memo) => openForm(memoCode(memo), removalForm("memo", "the Callbox", () => write("callbox_memo_remove", { p_id: memo.id, p_seen: memo.updated_at })));
  const reply = (memo, text, status, onSaved) => write("callbox_memo_reply", { p_id: memo.id, p_text: text, p_status: status }, onSaved);
  const replyActions = (memo) => [
    ...(canReply() ? [["Send reply", (text, clear) => reply(memo, text, null, clear)]] : []),
    ...(can("callbox.manage") ? getCodes().list("memo_status").filter(({ value }) => value !== memo.status).map(({ value, label }) => [`Mark ${label.toLowerCase()}`, (text, clear) => reply(memo, text, value, clear), true]) : [])
  ];

  const replyNote = (note) => note.kind === "STATUS"
    ? { ...note, title: `${statusOf(note.details.from).label} → ${statusOf(note.details.to).label}`, tone: statusOf(note.details.to).tone }
    : { ...note, title: "Reply" };

  function renderMemo(memo) {
    detailEl.hidden = !memo;
    if (!memo) return detailEl.replaceChildren();
    const follow = memo.case && linkedCase(memo.case.id);
    const label = memo.case && codedTitle(memo.case, caseCode(memo.case.id));
    detailEl.replaceChildren(
      sheetHead(`${memoCode(memo)} // ${kindOf(memo.kind).label}`, memo.subject, compose("div", "tag-list", statusTag(memo.status), marking(getAccess().classification(memo.classification)))),
      ...actionBar(canEdit(memo) ? [["Edit", () => openMemo(memo)], ["Reclassify", () => openReclassify(memo)], ["Remove", () => openRemove(memo)]] : []),
      documentSheet({
        key: "memo-record",
        label: "MEMO",
        facts: [
          ...(memo.case ? [{ term: "NetWatch case", description: follow ? linkButton(label, "Open joint case " + label, follow) : label }] : []),
          { term: "From", description: [agentLabel(memo.filer_name), memo.filer_rank].filter(Boolean).join(", ") },
          { term: "Filed", description: getWorldDateLabel(memo.created_at) }
        ],
        main: [documentBlock({ label: "MEMORANDUM", title: memo.subject, text: memo.body })],
        side: [blockHeading(`REPLIES (${formatCount(memo.notes.length)})`), replyActions(memo).length > 0 && composer.draw({ key: memo.id, placeholder: `Reply to ${memoCode(memo)}`, actions: replyActions(memo) }), timeline(memo.notes.map(replyNote), "No replies recorded.")]
      })
    );
  }

  const memoEntry = (memo) => codedPick({ title: memo.subject, detail: [memo.kind === TIP && kindOf(memo.kind).label, agentLabel(memo.filer_name), getWorldDateLabel(memo.created_at)].filter(Boolean).join(" · "), code: memoCode(memo), tone: statusOf(memo.status).tone });

  function render() {
    addEl.hidden = !can("callbox.file");
    tipEl.hidden = !canReply();
    const matches = textMatcher(searchEl.value);
    const shown = memos.filter((memo) => matches([memoCode(memo), memo.subject, memo.body, memo.filer_name, statusOf(memo.status).label, kindOf(memo.kind).label, memo.case && caseCode(memo.case.id)]));
    picker.drawList(listEl, {
      groups: groupByChoice(getCodes().list("memo_status"), shown),
      entry: memoEntry,
      emptyText: noneShown("memoranda", memos.length, notice)
    });
  }

  addEl.addEventListener("click", () => openMemo());
  tipEl.addEventListener("click", () => openMemo(null, TIP));
  searchEl.addEventListener("input", render);

  return {
    render,
    reveal(id) { searchEl.value = ""; picker.select(id); render(); },
    setData(rows) {
      memos = rows;
      notice = "";
      render();
    },
    reset() {
      memos = [];
      notice = LOADING;
      searchEl.value = "";
      say("");
      composer.reset();
      render();
    }
  };
}
