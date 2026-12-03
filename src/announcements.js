import { card, linkButton, part } from "./ui/dom.js";
import { reloadIfRefused, unwrap } from "./db.js";
import { getWorldDateLabel } from "./rules/dates.js";

const LOADING = "Loading announcements…";
const FAILED = "Could not load announcements.";

export function createAnnouncements({ rootEl, dialog, getSupabaseClient, can }) {
  const listEl = part(rootEl, "announcement-list");
  const noteEl = part(rootEl, "announcement-note");
  const postEl = part(rootEl, "announcement-post");
  let announcements = [];
  let notice = LOADING;
  let loadId = 0;

  function render() {
    rootEl.hidden = !can("announcements.view");
    postEl.hidden = !can("announcements.manage");
    listEl.replaceChildren(...announcements.map((entry) => card({ label: getWorldDateLabel(entry.created_at), title: entry.title, description: entry.author, onClick: () => openAnnouncement(entry) })));
    renderNote();
  }

  function renderNote() {
    noteEl.replaceChildren(notice || (announcements.length ? "" : "No announcements recorded."));
    if (notice === FAILED) noteEl.append(" ", linkButton("Retry", "Retry loading announcements", retry));
  }

  async function load() {
    const id = ++loadId;
    try {
      const data = await unwrap(getSupabaseClient().from("announcements").select("id, created_at, updated_at, title, body, author, edited_by").order("created_at", { ascending: false }));
      if (id !== loadId || (!notice && JSON.stringify(data) === JSON.stringify(announcements))) return;
      announcements = data;
      notice = "";
      render();
    } catch (error) {
      if (id === loadId) {
        notice = FAILED;
        renderNote();
      }
      throw error;
    }
  }

  function retry() {
    notice = LOADING;
    renderNote();
    load().catch(console.error);
  }

  async function change(name, args) {
    await unwrap(getSupabaseClient().rpc(name, args)).catch(reloadIfRefused(load));
    const loaded = await load().then(() => true, console.error);
    const saved = loaded && announcements.find(({ id }) => id === args.p_id);
    if (saved) openAnnouncement(saved);
    else dialog.close();
  }

  const open = (title, ...blocks) => dialog.open({ kicker: "NCFO // ANNOUNCEMENT", title, blocks });

  function openEditor(entry) {
    open(entry ? entry.title : "Post announcement", {
      type: "form",
      submitLabel: entry ? "Save announcement" : "Post announcement",
      fields: [
        { name: "title", label: "Title", maxLength: 80, value: entry?.title ?? "", required: true, wide: true },
        { name: "body", label: "Announcement", type: "textarea", rows: 8, maxLength: 4000, value: entry?.body ?? "", required: true }
      ],
      onSubmit: ({ title, body }) => change("announcement_save", { p_id: entry?.id ?? null, p_title: title, p_body: body, p_seen: entry?.updated_at ?? null })
    });
  }

  function openRemove(entry) {
    open(entry.title, {
      type: "form",
      submitLabel: "Remove announcement",
      note: "Remove this announcement from Home? A copy stays in the database.",
      fields: [],
      onSubmit: () => change("announcement_remove", { p_id: entry.id, p_seen: entry.updated_at })
    });
  }

  function openAnnouncement(entry) {
    open(entry.title,
      { type: "notes", notes: [{ title: entry.author, addedAt: entry.created_at, text: entry.body, meta: entry.edited_by && `Edited ${getWorldDateLabel(entry.updated_at)} by ${entry.edited_by}` }] },
      can("announcements.manage") && { type: "actions", actions: [["Edit", () => openEditor(entry)], ["Remove", () => openRemove(entry)]] }
    );
  }

  postEl.addEventListener("click", () => openEditor());

  return {
    load,
    render,
    reset() {
      loadId += 1;
      announcements = [];
      notice = LOADING;
      render();
    }
  };
}
