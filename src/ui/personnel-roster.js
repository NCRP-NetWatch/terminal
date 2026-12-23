import { button, cell, compose, element, flagSpec, gauge, keyList, part, tag, toned, writeTo } from "./dom.js";
import { ROSTER_COLUMNS, createRosterView } from "./roster.js";
import { createControl } from "./fields.js";
import { attempt } from "./forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../db.js";
import { postLabel } from "../access.js";
import { agentLabel, asOptions, formatList, personLabel, plural, titleCase } from "../rules/format.js";
import { getRelativeLabel, getWorldDateTimeLabel } from "../rules/dates.js";
import { nodeAssignmentOptions, subnodeAssignmentOptions } from "../rules/roster.js";
import { AUTOMATED } from "./history.js";

const EMPTY_FLAG = "—";
const CHANGES = { RANK: { title: "RANK CHANGE", empty: "Unassigned" }, FLAGS: { title: "FLAG CHANGE", empty: EMPTY_FLAG }, NAME: { title: "NAME CHANGE", empty: EMPTY_FLAG }, TITLE: { title: "TITLE CHANGE", empty: EMPTY_FLAG }, STATUS: { title: "STATUS CHANGE", empty: EMPTY_FLAG }, POST: { title: "POST CHANGE", empty: "None" }, SUBNODE_POST: { title: "SUBNODE POST CHANGE", empty: "None" }, NODE: { title: "NODE ASSIGNMENT", empty: "Unsorted" }, SUBNODE: { title: "SUBNODE ASSIGNMENT", empty: "None" } };
const sameFlags = (a, b) => [...a].sort().join() === [...b].sort().join();
const RESTRICTION_KINDS = { EMERGENCY: "Emergency suspension", REVIEW: "Terminal access restricted pending review" };
const restrictionTag = (restriction) => restriction.expired ? { label: "RESTRICTION EXPIRED", tone: "warning" } : { label: restriction.kind === "EMERGENCY" ? "SUSPENDED" : "RESTRICTED", tone: "danger" };
const REVIEW_WINDOW = 86_400_000;
const reviewClock = (restriction) => {
  const left = Date.parse(restriction.review_due) - Date.now();
  return toned(compose("div", "callout review-clock",
    element("span", "data-label", restriction.expired ? "Review deadline passed" : `Review due ${getRelativeLabel(restriction.review_due)}`),
    gauge(Math.min(REVIEW_WINDOW, Math.max(0, REVIEW_WINDOW - left)), REVIEW_WINDOW),
    element("b", "", getWorldDateTimeLabel(restriction.review_due))
  ), restriction.expired ? "warning" : "danger");
};

export function createPersonnelRoster({ submissions = () => [], files, register, rootEl, dialog, rpc, getAccess, args, ranks = () => getAccess().assignableRanks, titles, kicker = "COMMAND // ACCESS LOG" }) {
  const statusEl = part(rootEl, "roster-status");
  const legendEl = part(rootEl, "flag-legend");
  let roster = [];
  let loadId = 0;
  let controls = new WeakMap();

  const setStatus = writeTo(statusEl);
  const reloadNote = async () => await reloaded(load) ? "" : ` ${RELOAD_FAILED}`;
  const write = (name, values) => rpc(name, values).catch(reloadIfRefused(load));
  const displayName = (person) => personLabel(person.agent_name);
  const editableFlags = (person) => getAccess().assignableFlags.filter((flag) =>
    getAccess().ncfoRanks.includes(person.rank) || person.additional_flags.includes(flag));
  const assignableFlags = (person) => person.additional_flags.filter((flag) => editableFlags(person).includes(flag));
  const placements = (person, options, current) => options.filter(({ value }) => !value || value === current || person.nodes.includes(value));
  const holdingsNote = (person, data, suffix = "") => {
    const holdings = [[data?.armory_items, "issued item"], [data?.work_orders, "open work order"], [data?.armory_requests, "pending depot request"], [data?.pending_requests, "pending budget request"], [data?.evidence, "evidence item"], [data?.cases, "open case"]].filter(([count]) => count > 0).map(([count, label]) => plural(count, label));
    return holdings.length ? ` ${displayName(person)} still has ${formatList(holdings)}${suffix}.` : "";
  };

  const choose = (person, name, values, empty) => createControl({ name, type: "select", className: "field-compact", options: [...asOptions(values), ...(!getAccess().ncfoRanks.includes(person.rank) ? [{ value: "", label: empty }] : [])], value: person[name] ?? "" }, { label: `${titleCase(name)} for ${displayName(person)}` });

  const dismissed = (person) => Boolean(register?.forMember(person.user_id).some((entry) => entry.kind === "DISMISSAL" && entry.in_effect));

  const resigned = (person) => Boolean(register?.forMember(person.user_id).some((entry) => entry.kind === "RESIGNATION" && entry.in_effect));
  const ranked = (person) => getAccess().ncfoRanks.includes(person.rank);

  function statusBlock(person) {
    const access = getAccess();
    if (dismissed(person) && !person.active) return { type: "facts", items: [{ label: "Status", value: "Dismissed. Access is restored only if the dismissal is set aside and its register entry closed (SOP F.5.3).", wide: true }] };
    const fields = person.active && !dismissed(person) && access.ncfoRanks.includes(person.rank) ? [{ name: "reason", label: "Reason and when last on duty", type: "textarea", rows: 2, maxLength: 500, required: true }] : [];
    return { type: "form", heading: "Status", submitLabel: person.active ? "Set inactive" : "Reactivate", note: person.active ? `Set ${displayName(person)} inactive? ${access.text("command.personnel.dismiss")}` : `Reactivate ${displayName(person)}? ${resigned(person) ? "The agent returns as a Probationary Agent in ACADEMY (SOP F.5.3)." : "The agent’s rank and flags apply again (SOP F.4.3)."}`, fields, onSubmit: (values) => saveStatus(person, values) };
  }

  const statusTags = (person) => [...(!person.active ? [dismissed(person) ? { label: "DISMISSED", tone: "danger" } : { label: resigned(person) ? "RESIGNED" : "INACTIVE", tone: "neutral" }] : []), ...(person.restriction ? [restrictionTag(person.restriction)] : []), ...(submissions().some((row) => row.subject === person.user_id) ? [{ label: "SUBMISSION TO REVIEW", tone: "warning" }] : [])];
  function controlsOf(person) {
    if (!person.can_change_rank) return null;
    if (controls.has(person)) return controls.get(person);
    const selects = [choose(person, "rank", getAccess().ncfoRanks.includes(person.rank) ? ranks().filter((rank) => getAccess().ncfoRanks.includes(rank)) : ranks(), "Unassigned"), ...(titles ? [choose(person, "title", titles(person), "None")] : [])];
    const save = Object.assign(button("Save rank", () => void saveRank(person, selects, save)), { disabled: true });
    const held = selects.map((select) => select.value);
    selects.forEach((select) => select.addEventListener("input", () => { save.disabled = selects.every((entry, index) => entry.value === held[index]); }));
    controls.set(person, { selects, save });
    return controls.get(person);
  }
  const selectCell = (index, fallback) => (person) => {
    const controls = controlsOf(person);
    return cell(controls ? compose("span", "roster-edit", controls.selects[index], index === controls.selects.length - 1 && controls.save) : fallback(person));
  };
  const columns = [
    "agent",
    { key: "rank", ...ROSTER_COLUMNS.rank, cell: selectCell(0, (person) => person.rank || "Unassigned") },
    ...(titles ? [{ key: "title", label: "Title", cell: selectCell(1, (person) => person.title || EMPTY_FLAG) }] : ["subnode", "flags"])
  ];
  const view = createRosterView({ label: titles ? "NCPD roster" : "Personnel roster", columns, ...(titles ? { grouped: false } : { search: "Search agent, rank, NODE, or flag…", posts: () => getAccess().leadershipPosts }), onOpen: (person) => void openPerson(person), badges: statusTags });
  part(rootEl, "roster").replaceWith(view.el);
  const render = () => { controls = new WeakMap(); view.setRows(roster); };

  async function load() {
    setStatus("Loading personnel…");
    const id = ++loadId;
    const rows = await rpc("roster", args);
    if (id !== loadId) return;
    roster = rows;
    if (legendEl) keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: tag(flagSpec(item.flag)), description: item.description })));
    render();
    setStatus("");
  }

  const openPerson = (person) => files && ranked(person) ? files.open(person.user_id) : manage(person);

  async function manage(person) {
    const access = getAccess();
    const data = files && ranked(person) ? [] : await rpc("access_history", { p_target: person.user_id }).catch((error) => {
      if (access === getAccess()) setStatus(`Could not load access history. ${error.message}`);
    });
    if (!data || access !== getAccess() || !rootEl.checkVisibility()) return;
    const postField = (name, label, held, subnode) => ({ name, label, type: "select", value: held ?? "", options: [{ value: "", label: "None" }, ...access.leadershipPosts.filter((post) => Boolean(post.subnode) === subnode && (post.assignable || post.key === held)).map((post) => ({ value: post.key, label: postLabel(post) }))] });
    const fields = [
      ...(person.can_rename ? [{ name: "agent_name", label: "Agent name", maxLength: 40, value: person.agent_name ?? "", required: true }] : []),
      ...(person.can_set_node ? [{ name: "home_node", label: "Home NODE", type: "select", value: person.home_node ?? "", options: placements(person, nodeAssignmentOptions, person.home_node) }] : []),
      ...(person.can_set_subnode ? [{ name: "subnode_assignment", label: "SUBNODE assignment", type: "select", value: person.subnode_assignment ?? "", options: placements(person, subnodeAssignmentOptions, person.subnode_assignment) }] : []),
      ...(person.can_set_flags && editableFlags(person).length ? [{ name: "flags", label: "Additional permissions retained across assignments", type: "checkboxes", value: assignableFlags(person), options: asOptions(editableFlags(person)) }] : []),
      ...(person.can_set_post ? [postField("post", "Leadership post", person.post, false), ...(access.leadershipPosts.some((post) => post.subnode) ? [postField("subnode_post", "SUBNODE post", person.subnode_post, true)] : [])] : [])
    ];
    const history = {
      type: "notes",
      emptyText: "No rank, flag, name, or post changes recorded.",
      notes: data.map((entry) => ({
        title: CHANGES[entry.change]?.title ?? entry.change.toUpperCase(),
        text: CHANGES[entry.change] ? [entry.old_value, entry.new_value].map((value) => value || CHANGES[entry.change].empty).join(" → ") : entry.new_value,
        addedAt: entry.created_at,
        author: entry.actor_id ? agentLabel(entry.actor_name) : AUTOMATED,
        meta: entry.reason
      }))
    };
    const actions = [register?.appointment(person), files && ranked(person) && ["Open personnel file", () => void files.open(person.user_id)]].filter(Boolean);
    const blocks = [
      actions.length && { type: "actions", actions },
      person.duty_flags?.length && { type: "facts", items: [{ label: "Inherited from current duties", value: person.duty_flags.join(", ") }] },
      fields.length && { type: "form", heading: "Personnel record", note: person.can_set_post ? access.text("command.personnel.post") : "", submitLabel: "Save record", fields, onSubmit: (values) => saveRecord(person, values) },
      person.can_set_status && statusBlock(person),
      ...restrictionBlocks(person)
    ].filter(Boolean);
    dialog.open({ kicker, title: displayName(person), blocks: files && ranked(person) ? blocks : [...blocks, { ...history, ...(blocks.length && { heading: "Access history" }) }] });
  }

  function restrictionBlocks(person) {
    const restriction = person.restriction;
    if (!restriction) {
      const kinds = [person.can_restrict && "EMERGENCY", person.can_restrict_review && "REVIEW"].filter(Boolean);
      return kinds.length ? [{ type: "form", heading: "Restrict access", submitLabel: "Restrict access", note: getAccess().text("command.personnel.restrict"), fields: [
        { name: "kind", label: "Restriction", type: "select", value: kinds[0], options: kinds.map((value) => ({ value, label: RESTRICTION_KINDS[value] })), wide: true },
        { name: "grounds", label: "Grounds: the specific facts, shown to the agent", type: "textarea", rows: 3, maxLength: 1000, required: true },
        { name: "scope", label: "Scope", value: "Terminal access", maxLength: 200, wide: true },
        { name: "withhold", label: "Safety reason to withhold the grounds for now (optional)", maxLength: 500, wide: true }
      ], onSubmit: (values) => saveRestriction(person, "access_restrict", { p_target: person.user_id, p_kind: values.kind, p_grounds: values.grounds, p_scope: values.scope, p_withhold: values.withhold || null }, "Access restricted") }] : [];
    }
    const decisions = [{ value: "LIFT", label: restriction.expired ? "Record the expiry" : "Lift the restriction" }, ...(!restriction.expired ? [{ value: "CONTINUE", label: "Continue for 24 hours" }] : [])];
    return [
      { type: "content", heading: "Access restriction", content: reviewClock(restriction) },
      { type: "facts", items: [
        { label: "Restriction", value: RESTRICTION_KINDS[restriction.kind] },
        { label: "Grounds", value: restriction.grounds, wide: true },
        { label: "Scope", value: restriction.scope },
        { label: "Imposed", value: `${getWorldDateTimeLabel(restriction.imposed_at)} by ${agentLabel(restriction.imposer_name)}` },
        ...(restriction.withheld ? [{ label: "Grounds withheld from the agent", value: restriction.withheld, wide: true }] : [])
      ] },
      restriction.notes.length > 0 && { type: "notes", heading: "Reviews", notes: restriction.notes.map((note) => ({ ...note, title: note.details?.decision ?? "Review", meta: [note.details?.response && `Member's response: ${note.details.response}`, note.details?.next_review && `Next review ${getWorldDateTimeLabel(note.details.next_review)}`].filter(Boolean).join(" · ") })) },
      restriction.can_review && { type: "form", heading: "Review", submitLabel: "Record review", note: getAccess().text("command.personnel.review"), fields: [
        { name: "decision", label: "Decision", type: "select", value: decisions[0].value, options: decisions, wide: true },
        { name: "reasons", label: "Reasons", type: "textarea", rows: 3, maxLength: 1000, required: true },
        { name: "response", label: "Agent's response, if any", type: "textarea", rows: 2, maxLength: 1000 },
        ...(restriction.withheld ? [{ name: "disclose", label: "Notice", type: "checkboxes", value: [], options: [{ value: "yes", label: "The risk has passed: show the grounds to the agent" }] }] : [])
      ], onSubmit: (values) => saveRestriction(person, "access_review", { p_id: restriction.id, p_decision: values.decision, p_reasons: values.reasons, p_response: values.response || null, p_disclose: Boolean(values.disclose?.length) }, "Review recorded") }
    ];
  }

  async function saveRestriction(person, name, args, done) {
    await write(name, args);
    dialog.close();
    setStatus(`${done} for ${displayName(person)}.${await reloadNote()}`);
  }

  async function saveStatus(person, { reason } = {}) {
    const data = await write("set_active", { p_target_user_id: person.user_id, p_active: !person.active, ...(reason && { p_reason: reason }) });
    dialog.close();
    setStatus(`${displayName(person)} ${person.active ? "set inactive" : "reactivated"}.${holdingsNote(person, data)}${await reloadNote()}`);
  }

  async function saveRecord(person, { agent_name: name, flags, post, subnode_post: subnodePost = person.subnode_post ?? "", home_node: node, subnode_assignment: subnode }) {
    const nextNode = person.can_set_node ? node || null : person.home_node ?? null;
    const nextSubnode = person.can_set_subnode ? subnode || null : person.subnode_assignment ?? null;
    const changes = [
      person.can_rename && name !== (person.agent_name ?? "") && ["set_agent_name", { p_target_user_id: person.user_id, p_name: name }, "name changed"],
      (nextNode !== (person.home_node ?? null) || nextSubnode !== (person.subnode_assignment ?? null)) && ["set_node_assignments", { p_target_user_id: person.user_id, p_node: nextNode, p_subnode: nextSubnode }, "NODE assignments updated"],
      flags && !sameFlags(flags, assignableFlags(person)) && ["set_flags", { p_target_user_id: person.user_id, p_flags: flags }, "flags updated"],
      person.can_set_post && post !== (person.post ?? "") && ["set_post", { p_target_user_id: person.user_id, p_post: post || null }, "post updated"],
      person.can_set_post && subnodePost !== (person.subnode_post ?? "") && ["set_post", { p_target_user_id: person.user_id, p_post: subnodePost || null, p_subnode: true }, "SUBNODE post updated"]
    ].filter(Boolean);
    if (!changes.length) throw new Error("No changes to save.");
    const saved = [];
    let failure;
    try {
      for (const [name, args, label] of changes) {
        await write(name, args);
        saved.push(label);
      }
    } catch (error) {
      if (!saved.length) throw error;
      failure = error;
    }
    dialog.close();
    setStatus(`${titleCase(saved.join(" and "))} for ${displayName({ agent_name: name || person.agent_name })}.${failure ? ` Could not save the rest: ${failure.message}` : ""}${await reloadNote()}`);
  }

  async function saveRank(person, selects, saveButton) {
    const [newRank, newTitle = person.title ?? ""] = selects.map((select) => select.value);
    const sameRank = newRank === (person.rank ?? "");

    const send = (values) => write("set_rank", { p_target_user_id: person.user_id, p_rank: newRank || null, ...values });
    const report = async (result) => setStatus(`${sameRank ? "Title updated" : `Rank ${newRank ? "updated" : "cleared"}`}.${holdingsNote(person, result, newRank && person.active ? " the new rank does not allow" : "")}${await reloadNote()}`);
    if (!titles) return dialog.open({ kicker, title: displayName(person), blocks: [{
      type: "form", heading: `${person.rank || "Unassigned"} → ${newRank || "Unassigned"}`, note: getAccess().text("command.personnel.rank"), submitLabel: "Save rank",
      fields: [{ name: "reason", label: "Reason", maxLength: 1000, required: true, wide: true }],
      async onSubmit({ reason }) {
        const result = await send({ p_reason: reason });
        dialog.close();
        await report(result);
      }
    }] });
    const saved = await attempt([saveButton, ...selects], setStatus, `Saving rank for ${displayName(person)}…`, "Could not update the rank.", () => send({ p_title: newTitle || null }));
    if (saved) await report(saved.result);
  }

  return {
    load,
    loaded: () => roster.length > 0,
    awaiting: () => roster.filter(({ restriction }) => restriction?.can_review && !restriction.expired).length,
    manage(id) {
      const person = roster.find((row) => row.user_id === id);
      if (person) return manage(person);
    },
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
