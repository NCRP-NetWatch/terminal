import { emergencySacBlock } from "./nodes/command/emergency-sac.js";
import { getRelativeLabel, getWorldDateLabel, toWorldDateInput, fromWorldDateInput } from "./rules/dates.js";
import { groupByChoice, personLabel } from "./rules/format.js";
import { nodeAssignmentLabel } from "./rules/roster.js";
import { timeline } from "./ui/dialog.js";
import { actionBar, blockHeading, compose, element } from "./ui/dom.js";
import { formTab, galleryBlock, imageTab, portraitBlock } from "./ui/dossier.js";
import { authorOf } from "./ui/history.js";

const KICKER = "NETWATCH // PERSONNEL FILE";
const PAPER_GROUPS = [["service", "Submissions"], ["training", "Training"], ["personnel", "Personnel records"], ["decision", "Decisions"], ["intake", "Allegations"], ["review", "Findings"]].map(([value, label]) => ({ value, label }));

export function createPersonnel({ dialog, rpc, images, paperwork, getAccess, refreshAccess, can, clearance, text, peer, ensure, open: openNode, prepare }) {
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

  function show(file) {
    const name = personLabel(file.agent_name);
    let latest = file;
    const update = (run) => dialog.reopen(async () => { await run(); await images.load(); latest = await read(file.user_id); }, () => latest, show);
    const onRemove = (image) => update(() => images.remove(image));
    const history = element("div");
    const drawHistory = (events) => history.replaceChildren(timeline(events.map(eventNote), "No service events recorded."));
    drawHistory(file.events);
    const documents = documentsOf(file, () => void read(file.user_id).then((next) => drawHistory(next.events), console.error));
    const ranked = file.events.find((event) => event.entity === "agent" && event.action === "RANK");
    const actions = [
      ...(!file.own && can("personnel.view") ? [["Manage record", () => void peer("command").manage(file.user_id)]] : []),
      ...(can("watchtower.file") ? [["Open trace record", () => void openTrace(file).catch(console.error)]] : [])
    ];
    const details = file.details.filter(({ value }) => value);
    const tabs = file.can_edit ? [
      formTab("details", "Personal details", "Save details", {
        note: text("personnel.details"),
        fields: file.details.map(({ key, label, value }) => ({ name: key, label, type: "textarea", rows: 2, maxLength: 2000, value })),
        onSubmit: (values) => update(() => rpc("personnel_details_save", { p_agent: file.user_id, p_details: values }))
      }),
      imageTab(images, ({ purpose, caption, image }) => update(() => images.upload({ kind: purpose === "portrait" ? "target" : "personnel", id: file.record_id, purpose, caption, file: image })), text("personnel.attachments")),
      ...(file.can_manage ? [formTab("appointed", "Appointment date", "Correct date", {
        fields: [{ name: "date", label: "Appointed", type: "date", value: toWorldDateInput(file.appointed_on), required: true }, { name: "reason", label: "Reason for the correction", maxLength: 1000, required: true, wide: true }],
        onSubmit: ({ date, reason }) => update(() => rpc("personnel_appointed_save", { p_agent: file.user_id, p_date: fromWorldDateInput(date), p_reason: reason }))
      })] : [])
    ] : [];
    dialog.open({
      kicker: KICKER, title: name, layout: "dossier", clearance: file.own ? null : clearance("personnel.view"),
      tags: [{ label: file.state.label, tone: file.state.tone }, ...(file.flags ?? []).map((label) => ({ label, tone: "case" }))],
      blocks: [
        portraitBlock(images, file.record_id, name, onRemove),
        { type: "facts", area: "aside", heading: "Current record", items: [
          { label: "Rank", value: file.rank },
          ...(ranked ? [{ label: "In rank since", value: getWorldDateLabel(ranked.at) }] : []),
          ...(file.post_label ? [{ label: "Post", value: file.post_label, wide: true }] : []),
          { label: "Home NODE", value: file.home_node ? nodeAssignmentLabel(file.home_node) : "Unsorted" },
          ...(file.subnode_assignment ? [{ label: "SUBNODE", value: nodeAssignmentLabel(file.subnode_assignment) }] : []),
          { label: "Appointed", value: `${getWorldDateLabel(file.appointed_on)} · ${getRelativeLabel(file.appointed_on)}`, wide: true },
          ...(file.separation ? [{ label: file.separation.label, value: getWorldDateLabel(file.separation.at), wide: true }] : [])
        ] },
        details.length && { type: "facts", area: "aside", heading: "Personal details", items: details.map(({ label, value }) => ({ label, value, wide: true })) },
        galleryBlock(images, "personnel", file.record_id, name, onRemove),
        file.own && { ...emergencySacBlock(getAccess(), { rpc, refreshAccess, dialog }), area: "main" },
        file.own && { type: "content", area: "main", content: element("p", "intro", text("personnel.own")) },
        actions.length && { type: "actions", area: "main", actions },
        { type: "content", area: "main", heading: "Documents", content: documents },
        { type: "content", area: "main", heading: "Service history", content: history },
        tabs.length && { type: "tabs", area: "ops", id: "personnel-file-ops", heading: "Keep this file", tabs }
      ].filter((block) => block?.type)
    });
  }

  async function open(id = getAccess().userId) {
    const access = getAccess();
    try {
      const [file] = await Promise.all([read(id), prepare()]);
      if (access === getAccess()) show(file);
    } catch (error) {
      if (access === getAccess()) dialog.open({ kicker: KICKER, title: "Personnel file", blocks: [{ type: "facts", items: [{ label: "Could not open the file", value: error.message, wide: true }] }] });
    }
  }

  const source = (row) => canOpen(row.subject) && { label: "Open personnel file", open: () => open(row.subject) };
  paperwork.connect("service", { source, destination: () => ({ label: "Submit from your file", open: () => void open() }) });
  paperwork.connect("training", { source });

  return { open, canOpen };
}
