import { button, codedPick, compose, element, kickerOf, marking, part, readout, tag, writeTo } from "../../ui/dom.js";
import { createPicker } from "../../ui/navigation.js";
import { editTabs, notesList } from "../../ui/dialog.js";
import { removalForm } from "../../ui/forms.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { agentLabel, codedTitle, groupByChoice, noneShown, textMatcher } from "../../rules/format.js";
import { TIP, caseCode, memoCode as codeOf } from "../../rules/cases.js";
import { renderMarkdown } from "../../ui/markdown.js";
import { classificationField, reclassifyTab } from "../../ui/classification.js";

const LOADING = "Loading memoranda…";
const MEMO = "MEMO";
const memoCode = (memo) => codeOf(memo.id);

export function createMemoranda({ rootEl, dialog, can, getAccess, getCodes, write }) {
  const searchEl = part(rootEl, "search");
  const addEl = part(rootEl, "add");
  const tipEl = part(rootEl, "tip");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const kicker = kickerOf(rootEl);
  const openForm = dialog.formIn(kicker);
  const say = writeTo(part(rootEl, "status"));
  const picker = createPicker({ keyOf: (memo) => memo.id, onPick: renderMemo });
  const statusOf = (code) => getCodes().of("memo_status", code);
  const kindOf = (code) => getCodes().of("memo_kind", code);
  let memos = [];
  let notice = LOADING;

  const canEdit = (memo) => memo.filed_by === getAccess().userId || can("callbox.manage");
  const statusTag = (code) => tag(statusOf(code));

  const fields = (memo, kind) => [
    { name: "subject", label: "Subject", maxLength: 120, value: memo?.subject ?? "", required: true, wide: true },
    ...(memo ? [] : [classificationField(getAccess(), "memos")]),
    { name: "body", label: kind === TIP ? "Tip" : "Memorandum", type: "textarea", rows: 14, maxLength: 8000, value: memo?.body ?? "", required: true, rich: true }
  ];

  const save = (memo, kind) => async ({ subject, classification = memo?.classification, body }) => {
    let saved;
    return await write("callbox_memo_save", { p_id: memo?.id ?? null, p_subject: subject, p_body: body, p_readers: classification, p_seen: memo?.updated_at ?? null, p_kind: kind }, (id) => {
      saved = id;
      picker.select(id);
    }) ?? say(`${memoCode({ id: saved })} ${memo ? "saved" : "filed"}.`);
  };

  const memoForm = (memo, kind = memo?.kind ?? MEMO) => {
    const noun = kind === TIP ? "tip" : "memo";
    return dialog.form({ submitLabel: memo ? `Save ${noun}` : `File ${noun}`, note: `Write the ${noun} in Markdown.`, fields: fields(memo, kind), run: save(memo, kind) });
  };

  function openEdit(memo) {
    dialog.open({
      kicker,
      title: memoCode(memo),
      blocks: [editTabs("memo", "Memo", memoForm(memo), dialog.form(removalForm("memo", "the Callbox", () => write("callbox_memo_remove", { p_id: memo.id, p_seen: memo.updated_at }))), "Remove", [reclassifyTab(dialog, getAccess(), "memos", memo, write)])]
    });
  }

  function openReply(memo) {
    const manage = can("callbox.manage");
    openForm(memoCode(memo), {
      submitLabel: manage ? "Save" : "Send reply",
      fields: [
        ...(manage ? [{ name: "status", label: "Status", type: "select", value: memo.status, options: getCodes().list("memo_status") }] : []),
        { name: "text", label: "Reply", type: "textarea", rows: 5, maxLength: 1000, required: !manage, rich: true }
      ],
      run: ({ text, status }) => write("callbox_memo_reply", { p_id: memo.id, p_text: text, p_status: status ?? null })
    });
  }

  const replyNote = (note) => note.kind === "STATUS"
    ? { ...note, title: `${statusOf(note.details.from).label} → ${statusOf(note.details.to).label}`, tone: statusOf(note.details.to).tone }
    : { ...note, title: "Reply" };

  function renderMemo(memo) {
    detailEl.hidden = !memo;
    if (!memo) return;
    const actions = [button("Reply", () => openReply(memo)), ...(canEdit(memo) ? [button("Edit", () => openEdit(memo))] : [])];
    const article = element("article", "document-page prose");
    article.setAttribute("aria-label", memo.subject);
    article.append(
      element("h2", "", memo.subject),
      readout([
        { term: "Reference", description: memoCode(memo) },
        { term: "Type", description: tag(kindOf(memo.kind)) },
        { term: "Status", description: statusTag(memo.status) },
        ...(memo.case ? [{ term: "NetWatch case", description: codedTitle(memo.case, caseCode(memo.case.id)) }] : []),
        { term: "Distribution", description: marking(getAccess().classification(memo.classification)) },
        { term: "From", description: [agentLabel(memo.filer_name), memo.filer_rank].filter(Boolean).join(", ") },
        { term: "Filed", description: getWorldDateLabel(memo.created_at) }
      ]),
      element("hr"),
      renderMarkdown(memo.body),
      element("h3", "", "Replies"),
      notesList(memo.notes.map(replyNote), "No replies recorded.")
    );
    detailEl.replaceChildren(compose("div", "document-toolbar", ...actions), article);
  }

  const memoEntry = (memo) => codedPick({ title: memo.subject, detail: [memo.kind === TIP && kindOf(memo.kind).label, agentLabel(memo.filer_name), getWorldDateLabel(memo.created_at)].filter(Boolean).join(" · "), code: memoCode(memo), tone: statusOf(memo.status).tone });

  function render() {
    addEl.hidden = !can("callbox.file");
    tipEl.hidden = !can("callbox.view");
    const matches = textMatcher(searchEl.value);
    const shown = memos.filter((memo) => matches([memoCode(memo), memo.subject, memo.body, memo.filer_name, statusOf(memo.status).label, kindOf(memo.kind).label, memo.case && caseCode(memo.case.id)]));
    picker.drawList(listEl, {
      groups: groupByChoice(getCodes().list("memo_status"), shown),
      entry: memoEntry,
      emptyText: noneShown("memoranda", memos.length, notice)
    });
  }

  addEl.addEventListener("click", () => dialog.open({ kicker, title: "File memo", blocks: [memoForm()] }));
  tipEl.addEventListener("click", () => dialog.open({ kicker, title: "File tip", blocks: [memoForm(null, TIP)] }));
  searchEl.addEventListener("input", render);

  return {
    render,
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
      render();
    }
  };
}
