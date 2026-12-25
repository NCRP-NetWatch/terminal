import { emergencySacBlock } from "./nodes/command/emergency-sac.js";
import { ownStep } from "./rules/conduct.js";
import { getRelativeLabel, getWorldDateLabel, getWorldDateTimeLabel, toWorldDateInput, fromWorldDateInput } from "./rules/dates.js";
import { agentLabel, formatCount, groupByChoice, personLabel, plural, recordCode } from "./rules/format.js";
import { nodeAssignmentLabel } from "./rules/roster.js";
import { noticeBlock, notesList, renderBlock, timeline } from "./ui/dialog.js";
import { actionBar, blockHeading, compose, element, linkButton, stepLine } from "./ui/dom.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded, sendEach } from "./db.js";
import { dossier, fact, filePhoto, fileTabs, imageTab } from "./ui/dossier.js";
import { authorOf } from "./ui/history.js";
import { openWork } from "./ui/responsibility.js";
import { createPersonnelRecord, reviewClock, standingTags } from "./ui/personnel-record.js";

const KICKER = "NETWATCH // PERSONNEL FILE";
const CHANGE_LABELS = { RANK: "Rank", TITLE: "Title", FLAGS: "Permissions", NAME: "Agent name", STATUS: "Status", POST: "Leadership post", SUBNODE_POST: "SUBNODE post", NODE: "Home NODE", SUBNODE: "SUBNODE" };
const DUTIES = [["watchtower", "watchtower", ["watchtower", "main"]], ["bridewell", "bridewell", ["watchtower", "main"]], ["commission", "command", ["command", "affairs"], ["command", "ncpd"]], ["depot", "depot", ["depot", "armory"], ["depot", "evidence"]]];
const KIND_LABELS = { external: "NCPD", staff: "NCRP STAFF" };
const PAPER_GROUPS = [["service", "Submissions"], ["training", "Training"], ["personnel", "Personnel records"], ["notice", "Notices of allegation"], ["answer", "Answers"], ["decision", "Decisions"], ["appeal", "Requests for reconsideration"], ["intake", "Allegations"], ["review", "Findings"]].map(([value, label]) => ({ value, label }));

export function createPersonnel({ dialog, files, rpc, images, paperwork, getAccess, refreshAccess, can, clearance, text, peer, atHand, openTarget, prepare }) {
  const canOpen = (id) => Boolean(id) && (id === getAccess().userId || can("personnel.view"));
  const record = createPersonnelRecord({ rpc, getAccess });
  const link = (id, name, label = name) => canOpen(id) && name ? linkButton(label, `Open personnel file for ${name}`, () => void open(id)) : label;
  const links = (people) => people.some(({ user_id: id }) => canOpen(id))
    ? compose("span", "link-row", ...people.map(({ user_id: id, agent_name: name }) => link(id, name, agentLabel(name))))
    : people.map(({ agent_name: name }) => agentLabel(name)).join(", ") || "—";

  async function read(id, ncpd) {
    const listed = ncpd || can("personnel.view") ? rpc("roster", ncpd ? { p_ncpd: true } : undefined) : [];
    const filed = () => rpc("personnel_file", { p_agent: id });
    const early = !ncpd && filed();
    if (early) early.catch(() => {});
    const person = (await listed).find((entry) => entry.user_id === id);
    if (!person || record.ranked(person)) return { ...await (early || filed()), person };
    const events = (await rpc("access_history", { p_target: id })).map(({ change, created_at: at, actor_id: actorId, actor_name: actor, old_value: from, new_value: to, reason }) => ({ label: CHANGE_LABELS[change] ?? change, at, actor, manual: !actorId, from, to, reason }));
    return { ...person, person, events };
  }

  function eventNote(event) {
    return {
      title: event.label, text: event.from ? `${event.from} → ${event.to || "None"}` : event.to ?? "", addedAt: event.at, author: authorOf(event), meta: event.reason,
      ...(event.entity === "register" && can("register.view") && { onOpen: () => void peer("command").openRegister(event.record).catch(console.error), openLabel: `Open ${event.label}` })
    };
  }

  function documentsOf(file, onChange) {
    const ctx = { id: file.user_id, subject: file.user_id, label: personLabel(file.agent_name) };
    const flows = file.own ? ["service"] : ["personnel", "training", "intake"];
    const el = element("div", "stack");
    let drawn = false;
    return paperwork.live(el, () => {
      const groups = groupByChoice(PAPER_GROUPS, paperwork.records().filter((row) => row.subject === file.user_id), (row) => row.workflow);
      el.replaceChildren(
        ...groups.flatMap(({ label, rows }) => [blockHeading(label.toUpperCase()), compose("div", "pick-list", ...rows.map((row) => paperwork.pick(row, "")))]),
        ...(groups.length ? [] : [element("p", "form-note", paperwork.notice() || "No documents on file.")]),
        ...actionBar(flows.flatMap((flow) => paperwork.formActions(flow, ctx)))
      );
      if (drawn) onChange();
      drawn = true;
    });
  }

  function conductLine(row) {
    const { title, state, by, due, reads, stage, tone } = ownStep(row);
    const paper = paperwork.records().find(({ id }) => id === row[reads]);
    const ctx = { parent: row.id, label: title };
    return stepLine(element("strong", "", title), [state, due && `${by} ${getRelativeLabel(due)} · ${getWorldDateTimeLabel(due)}`].filter(Boolean).join(" · "), tone, [
      ...row.may.flatMap((flow) => paperwork.formActions(flow, ctx)).map((action) => [...action, stage === "HEARD" ? "" : "button-primary"]),
      ...(paper ? [[`Read the ${reads}`, () => paperwork.read(paper)]] : [])
    ], text(`personnel.conduct.${stage.toLowerCase()}`));
  }

  function dutiesOf(id, name) {
    const el = compose("div", "stack", element("p", "form-note", "Loading assignments…"));
    const access = getAccess();
    const sources = DUTIES.filter(([node]) => access.nodes.some(({ id: open }) => open === node));
    void Promise.allSettled(sources.map(([, , ...pages]) => Promise.all(pages.map((page) => atHand(...page))))).then((results) => {
      if (access !== getAccess()) return;
      const failed = results.some(({ status }) => status === "rejected");
      const saved = (message) => { files.refresh(); files.say(message); };
      const held = sources.flatMap(([, node], index) => results[index].status === "rejected" ? [] : peer(node).assignments(id, saved));
      const open = held.flatMap((section) => section.open ?? []);
      const send = async (calls) => {
        await sendEach(rpc, "responsibility_assign", calls);
        saved(`${plural(calls.length, "record")} reassigned.`);
      };
      el.replaceChildren(
        ...actionBar(open.length ? [["Reassign open work", () => dialog.formIn(KICKER)(name, openWork(open, name, { text, send }))]] : []),
        ...held.flatMap(({ heading, notes, actions = [] }) => [blockHeading(`${heading} (${formatCount(notes.length)})`, ...actions), notesList(notes, "None on record.")]),
        ...(failed ? [element("p", "form-note", "Could not load every assignment. Reopen the file to try again.")] : [])
      );
    });
    return [el];
  }

  async function open(id = getAccess().userId, { ncpd = false, onChange, ...choices } = {}) {
    const access = getAccess();
    const view = {};
    let file;
    const load = async () => { [file] = await Promise.all([read(id, ncpd), images.load()]); };
    try {
      file = await files.wait({ kicker: KICKER, title: "Personnel file" }, Promise.all([read(id, ncpd), prepare(), id !== access.userId && can("register.view") && peer("command").loadRegister().catch(console.error)]).then(([data]) => data));
      if (!file || access !== getAccess()) return;
    } catch (error) {
      if (access === getAccess()) dialog.open({ kicker: KICKER, title: "Personnel file", blocks: [noticeBlock("Could not open the file", error.message)] });
      return;
    }
    const name = () => personLabel(file.agent_name);
    const update = (run) => async (values) => {
      const done = await run(values).catch(reloadIfRefused(load));
      const fresh = await reloaded(load, onChange);
      files.refresh();
      files.say(fresh ? done : RELOAD_FAILED);
    };
    const saving = (write, done) => update(async (values) => { await write(values); return done; });
    const openForm = dialog.formIn(KICKER);
    const edit = (heading, block) => () => openForm(name(), { ...block, heading });
    const entries = () => can("register.view") ? peer("command").registerEntries(id) : [];

    function sideOf() {
      const details = file.details.filter(({ value }) => value);
      const portrait = images.portraitOf("target", file.record_id);
      const photos = [...(portrait ? [portrait] : []), ...images.of("personnel", file.record_id, "attachment")];
      const picture = imageTab(images, ({ purpose, ...image }) => images.upload({ kind: purpose === "portrait" ? "target" : "personnel", id: file.record_id, purpose, ...image }), { note: text("personnel.attachments") }).block;
      return [
        blockHeading("PERSONAL DETAILS", file.can_edit && ["Edit", edit("Personal details", {
          submitLabel: "Save details",
          note: text("personnel.details"),
          fields: file.details.map(({ key, label, value }) => ({ name: key, label, type: "textarea", rows: 2, maxLength: 2000, value })),
          run: saving((values) => rpc("personnel_details_save", { p_agent: id, p_details: values }), "Personal details saved.")
        })]),
        details.length ? renderBlock({ type: "facts", items: details.map(({ label, value }) => ({ label, value, wide: true })) }) : element("p", "form-note", "No personal details recorded."),
        blockHeading("IMAGES", file.can_edit && ["Add", edit("Add images", { ...picture, run: update(async (values) => await picture.onSubmit(values) ?? "Images added.") })]),
        images.gallery(photos, { label: name(), onRemove: saving((image) => images.remove(image), "Image removed.") })
      ];
    }

    function recordOf() {
      const history = element("div");
      const conduct = element("section", "stack");
      const drawHistory = () => {
        history.replaceChildren(timeline(file.events.map(eventNote), "No service events recorded."));
        conduct.replaceChildren(...(file.conduct?.length ? [blockHeading("INTERNAL AFFAIRS"), ...file.conduct.map(conductLine)] : []));
        conduct.hidden = !file.conduct?.length;
      };
      drawHistory();
      return [
        conduct,
        ...(file.record_id ? [compose("section", "stack", blockHeading("DOCUMENTS"), documentsOf(file, () => void read(id, ncpd).then((next) => { file = next; drawHistory(); }, console.error)))] : []),
        compose("section", "stack", blockHeading("SERVICE HISTORY"), history)
      ];
    }

    function dateBlock() {
      return renderBlock({
        type: "form", heading: "Appointment date", submitLabel: "Correct date",
        fields: [{ name: "date", label: "Appointed", type: "date", value: toWorldDateInput(file.appointed_on), required: true }, { name: "reason", label: "Reason for the correction", maxLength: 1000, required: true, wide: true }],
        onSubmit: saving(({ date, reason }) => rpc("personnel_appointed_save", { p_agent: id, p_date: fromWorldDateInput(date), p_reason: reason }), "Appointment date corrected.")
      });
    }

    function draw() {
      const { person } = file;
      const ranked = file.events.find((event) => event.entity === "agent" && event.action === "RANK");
      const emergency = file.own && emergencySacBlock(getAccess(), { rpc, refreshAccess, dialog: files });
      const forms = person ? record.draw(person, { entries: entries(), update, ...choices }) : { record: [], access: [] };
      const managed = [...forms.record, ...(file.can_manage ? [dateBlock()] : [])];
      const tabs = [
        { id: "file", lead: true, label: "File", draw: recordOf },
        ...(file.record_id ? [{ id: "duties", label: "Assignments", draw: () => dutiesOf(id, name()) }] : []),
        ...(managed.length ? [{ id: "manage", label: "Manage record", draw: () => [compose("div", "record-forms", ...managed)] }] : []),
        ...(forms.access.length ? [{ id: "access", label: person.restriction ? "Access restriction" : "Restrict access", draw: () => [compose("div", "record-forms", ...forms.access)] }] : [])
      ];
      const appointment = person && can("register.view") && peer("command").appointment(person, update(async () => "Appointment filed."));
      const standing = person ? standingTags(person, entries()) : [];
      return dossier({
        visual: filePhoto(images, file.record_id, name()),
        code: `${file.record_id ? recordCode("TGT", file.record_id) : KIND_LABELS[file.kind] ?? "UNASSIGNED"} // PERSONNEL`,
        name: name(),
        tags: [...(file.state ? [{ label: file.state.label, tone: file.state.tone }, ...(person?.restriction ? standing.slice(-1) : [])] : standing), ...(file.flags ?? []).map((label) => ({ label, tone: "case" }))],
        note: file.own && element("p", "form-note", text("personnel.own")),
        facts: [
          fact("Rank", file.rank ?? "Unassigned"),
          ...(file.title ? [fact("Title", file.title)] : []),
          ...(ranked ? [fact("In rank since", getWorldDateLabel(ranked.at))] : []),
          ...(file.post_label ? [fact("Post", file.post_label)] : []),
          ...(file.record_id ? [fact("Home NODE", file.home_node ? nodeAssignmentLabel(file.home_node) : "Unsorted")] : []),
          ...(file.subnode_assignment ? [fact("SUBNODE", nodeAssignmentLabel(file.subnode_assignment))] : []),
          ...(file.appointed_on ? [fact("Appointed", `${getWorldDateLabel(file.appointed_on)} · ${getRelativeLabel(file.appointed_on)}`)] : []),
          ...(file.separation ? [fact(file.separation.label, getWorldDateLabel(file.separation.at))] : [])
        ],
        actions: [
          ...(appointment ? [appointment] : []),
          ...(file.record_id && can("watchtower.file") ? [["Open trace record", () => void openTarget(file.record_id).catch((error) => files.say(error.message))]] : [])
        ],
        side: file.record_id ? sideOf() : [],
        main: [
          ...(emergency ? [renderBlock(emergency)] : []),
          ...(person?.restriction ? [reviewClock(person.restriction)] : []),
          ...(tabs.length > 1 ? [fileTabs(view, tabs)] : recordOf())
        ]
      });
    }
    files.open({ key: `agent:${id}`, title: name, kicker: KICKER, clearance: id === access.userId ? null : clearance("personnel.view"), draw });
  }

  const source = (row) => canOpen(row.subject) && { label: "Open personnel file", open: () => open(row.subject) };
  paperwork.connect("service", { source, destination: () => ({ label: "Submit from your file", open: () => void open() }) });
  paperwork.connect("training", { source });

  return { open, canOpen, link, links };
}
