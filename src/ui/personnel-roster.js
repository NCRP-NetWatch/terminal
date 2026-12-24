import { button, cell, compose, flagSpec, keyList, part, tag, writeTo } from "./dom.js";
import { createControl } from "./fields.js";
import { attempt } from "./forms.js";
import { createPersonnelRecord, standingTags } from "./personnel-record.js";
import { ROSTER_COLUMNS, createRosterView } from "./roster.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../db.js";
import { asOptions, personLabel, titleCase } from "../rules/format.js";

const TO_REVIEW = { label: "SUBMISSION TO REVIEW", tone: "warning" };

export function createPersonnelRoster({ submissions = () => [], entriesOf = () => [], personnel, rootEl, rpc, getAccess, ncpd = false, ranks, titles }) {
  const legendEl = part(rootEl, "flag-legend");
  const setStatus = writeTo(part(rootEl, "roster-status"));
  const { ranked, rankOptions, saveRank } = createPersonnelRecord({ rpc, getAccess });
  let roster = [];
  let loadId = 0;
  let controls = new WeakMap();

  const statusTags = (person) => [...standingTags(person, entriesOf(person)), ...(submissions().some((row) => row.subject === person.user_id) ? [TO_REVIEW] : [])];
  const choose = (person, name, options) => createControl({ name, type: "select", className: "field-compact", options, value: person[name] ?? "" }, { label: `${titleCase(name)} for ${personLabel(person.agent_name)}` });

  function controlsOf(person) {
    if (!person.can_change_rank) return null;
    if (controls.has(person)) return controls.get(person);
    const selects = [choose(person, "rank", rankOptions(person, ranks?.())), ...(titles ? [choose(person, "title", [...asOptions(titles(person)), { value: "", label: "None" }])] : [])];
    const held = selects.map((select) => select.value);
    const reason = createControl({ name: "reason", placeholder: "Reason for the change", maxLength: 1000, className: "field-compact", hidden: true }, { label: `Reason for the rank change of ${personLabel(person.agent_name)}` });
    const save = Object.assign(button("Save rank", () => void submit()), { disabled: true });
    const submit = async () => {
      const [rank, title] = selects.map((select) => select.value);
      if (!reason.hidden && !reason.value.trim()) return reason.focus(), setStatus("Give the reason for the rank change (SOP F.2).");
      const saved = await attempt([save, reason, ...selects], setStatus, `Saving rank for ${personLabel(person.agent_name)}…`, "Could not update the rank.", () => saveRank(person, { rank, title, reason: reason.value.trim() }).catch(reloadIfRefused(refetch)));
      if (saved) setStatus(await reloaded(load) ? saved.result : RELOAD_FAILED);
    };
    const update = () => {
      save.disabled = selects.every((select, index) => select.value === held[index]);
      reason.hidden = save.disabled || !(ranked(person) || getAccess().ncfoRanks.includes(selects[0].value));
      reason.title = getAccess().text("command.personnel.rank");
    };
    selects.forEach((select) => select.addEventListener("input", update));
    reason.addEventListener("keydown", (event) => { if (event.key === "Enter") void submit(); });
    controls.set(person, { selects, tools: [reason, save] });
    return controls.get(person);
  }

  const selectCell = (index, fallback) => (person) => {
    const { selects, tools } = controlsOf(person) ?? {};
    return cell(selects ? compose("span", "roster-edit", selects[index], ...(index === selects.length - 1 ? tools : [])) : fallback(person));
  };
  const columns = [
    "agent",
    { key: "rank", ...ROSTER_COLUMNS.rank, cell: selectCell(0, (person) => person.rank || "Unassigned") },
    ...(titles ? [{ key: "title", label: "Title", cell: selectCell(1, (person) => person.title || "—") }] : ["subnode", "flags"])
  ];
  const onOpen = (person) => void personnel.open(person.user_id, { ncpd, ranks: ranks?.(), titles: titles?.(person), onChange: load });
  const view = createRosterView({ label: ncpd ? "NCPD roster" : "Personnel roster", columns, ...(ncpd ? { grouped: false } : { search: "Search agent, rank, NODE, or flag…", posts: () => getAccess().leadershipPosts }), onOpen, badges: statusTags });
  part(rootEl, "roster").replaceWith(view.el);

  async function refetch() {
    const id = ++loadId;
    const rows = await rpc("roster", ncpd ? { p_ncpd: true } : undefined);
    if (id !== loadId) return;
    roster = rows;
  }

  async function load() {
    if (!roster.length) setStatus("Loading personnel…");
    await refetch();
    controls = new WeakMap();
    if (legendEl) keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: tag(flagSpec(item.flag)), description: item.description })));
    view.setRows(roster);
    setStatus("");
  }

  return {
    load,
    all: () => roster,
    loaded: () => roster.length > 0,
    awaiting: () => roster.filter(({ restriction }) => restriction?.can_review && !restriction.expired).length,
    refresh: () => view.setRows(roster),
    reset() {
      loadId += 1;
      roster = [];
      view.reset();
      legendEl?.replaceChildren();
      setStatus("");
    }
  };
}
