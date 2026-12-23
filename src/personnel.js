import { emergencySacBlock } from "./nodes/command/emergency-sac.js";
import { getRelativeLabel, getWorldDateLabel, toWorldDateInput, fromWorldDateInput } from "./rules/dates.js";
import { groupByChoice, personLabel, recordCode } from "./rules/format.js";
import { nodeAssignmentLabel } from "./rules/roster.js";
import { renderBlock, timeline } from "./ui/dialog.js";
import { actionBar, blockHeading, compose, element } from "./ui/dom.js";
import { dossier, fact, filePhoto, imageTab } from "./ui/dossier.js";
import { authorOf } from "./ui/history.js";

const KICKER = "NETWATCH // PERSONNEL FILE";
const PAPER_GROUPS = [["service", "Submissions"], ["training", "Training"], ["personnel", "Personnel records"], ["decision", "Decisions"], ["intake", "Allegations"], ["review", "Findings"]].map(([value, label]) => ({ value, label }));

export function createPersonnel({ dialog, files, rpc, images, paperwork, getAccess, refreshAccess, can, clearance, text, peer, ensure, prepare }) {
  const canOpen = (id) => Boolean(id) && (id === getAccess().userId || can("personnel.view"));
  const read = (id) => rpc("personnel_file", { p_agent: id });

  function eventNote(event) {
    const entry = event.entity === "register" && peer("command").registerEntry(event.record);
    return {
      title: event.label, text: event.from ? `${event.from} → ${event.to || "None"}` : event.to ?? "", addedAt: event.at, author: authorOf(event), meta: event.reason,
      ...(entry && { onOpen: () => peer("command").openEntry(entry), openLabel: `Open ${event.label}` })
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

  async function openTrace(file) {
    await ensure("watchtower");
    const { intel } = peer("watchtower");
    intel.openTarget(intel.findTargetById(file.record_id));
  }

  async function open(id = getAccess().userId) {
    const access = getAccess();
    let file;
    try {
      [file] = await Promise.all([read(id), prepare()]);
      if (access !== getAccess()) return;
    } catch (error) {
      if (access === getAccess()) dialog.open({ kicker: KICKER, title: "Personnel file", blocks: [{ type: "facts", items: [{ label: "Could not open the file", value: error.message, wide: true }] }] });
      return;
    }
    const name = () => personLabel(file.agent_name);
    const update = async (run, done) => {
      await run();
      await images.load();
      file = await read(id);
      files.refresh();
      files.say(done);
    };
    const openForm = dialog.formIn(KICKER);
    const edit = (label, done, { onSubmit, ...block }) => [label, () => openForm(name(), { ...block, heading: label, run: (values) => update(() => onSubmit(values), done) })];
    const onRemove = (image) => update(() => images.remove(image), "Image removed.");

    function draw() {
      const history = element("div");
      const drawHistory = () => history.replaceChildren(timeline(file.events.map(eventNote), "No service events recorded."));
      drawHistory();
      const documents = documentsOf(file, () => void read(id).then((next) => { file = next; drawHistory(); }, console.error));
      const ranked = file.events.find((event) => event.entity === "agent" && event.action === "RANK");
      const details = file.details.filter(({ value }) => value);
      const portrait = images.portraitOf("target", file.record_id);
      const photos = [...(portrait ? [portrait] : []), ...images.of("personnel", file.record_id, "attachment")];
      const emergency = file.own && emergencySacBlock(getAccess(), { rpc, refreshAccess, dialog: files });
      const picture = imageTab(images, ({ purpose, caption, image }) => images.upload({ kind: purpose === "portrait" ? "target" : "personnel", id: file.record_id, purpose, caption, file: image }), text("personnel.attachments")).block;
      return dossier({
        visual: filePhoto(images, file.record_id, name()),
        code: `${recordCode("TGT", file.record_id)} // PERSONNEL`,
        name: name(),
        tags: [{ label: file.state.label, tone: file.state.tone }, ...(file.flags ?? []).map((label) => ({ label, tone: "case" }))],
        note: file.own && element("p", "form-note", text("personnel.own")),
        facts: [
          fact("Rank", file.rank),
          ...(ranked ? [fact("In rank since", getWorldDateLabel(ranked.at))] : []),
          ...(file.post_label ? [fact("Post", file.post_label)] : []),
          fact("Home NODE", file.home_node ? nodeAssignmentLabel(file.home_node) : "Unsorted"),
          ...(file.subnode_assignment ? [fact("SUBNODE", nodeAssignmentLabel(file.subnode_assignment))] : []),
          fact("Appointed", `${getWorldDateLabel(file.appointed_on)} · ${getRelativeLabel(file.appointed_on)}`),
          ...(file.separation ? [fact(file.separation.label, getWorldDateLabel(file.separation.at))] : [])
        ],
        actions: [
          ...(!file.own && can("personnel.view") ? [["Manage record", () => void peer("command").manage(file.user_id)]] : []),
          ...(can("watchtower.file") ? [["Open trace record", () => void openTrace(file).catch(console.error)]] : []),
          ...(file.can_manage ? [edit("Correct appointment date", "Appointment date corrected.", {
            submitLabel: "Correct date",
            fields: [{ name: "date", label: "Appointed", type: "date", value: toWorldDateInput(file.appointed_on), required: true }, { name: "reason", label: "Reason for the correction", maxLength: 1000, required: true, wide: true }],
            onSubmit: ({ date, reason }) => rpc("personnel_appointed_save", { p_agent: id, p_date: fromWorldDateInput(date), p_reason: reason })
          })] : [])
        ],
        side: [
          blockHeading("PERSONAL DETAILS", file.can_edit && ["Edit", edit("Personal details", "Personal details saved.", {
            submitLabel: "Save details",
            note: text("personnel.details"),
            fields: file.details.map(({ key, label, value }) => ({ name: key, label, type: "textarea", rows: 2, maxLength: 2000, value })),
            onSubmit: (values) => rpc("personnel_details_save", { p_agent: id, p_details: values })
          })[1]]),
          details.length ? renderBlock({ type: "facts", items: details.map(({ label, value }) => ({ label, value, wide: true })) }) : element("p", "form-note", "No personal details recorded."),
          blockHeading("IMAGES", file.can_edit && ["Add", edit("Add image", "Image added.", picture)[1]]),
          images.gallery(photos, { label: name(), onRemove })
        ],
        main: [
          ...(emergency ? [renderBlock(emergency)] : []),
          compose("section", "stack", blockHeading("DOCUMENTS"), documents),
          compose("section", "stack", blockHeading("SERVICE HISTORY"), history)
        ]
      });
    }
    files.open({ key: `agent:${id}`, title: name, kicker: KICKER, clearance: file.own ? null : clearance("personnel.view"), draw });
  }

  const source = (row) => canOpen(row.subject) && { label: "Open personnel file", open: () => open(row.subject) };
  paperwork.connect("service", { source, destination: () => ({ label: "Submit from your file", open: () => void open() }) });
  paperwork.connect("training", { source });

  return { open, canOpen };
}
