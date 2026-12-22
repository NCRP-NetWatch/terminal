import { button, cell, compose, element, flagSpec, flagTags, gauge, keyList, linkButton, part, tag, toned, writeTo } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { postLabel } from "../../access.js";
import { agentLabel, asOptions, formatList, personLabel, plural, titleCase } from "../../rules/format.js";
import { getRelativeLabel, getWorldDateTimeLabel } from "../../rules/dates.js";
import { nodeAssignmentLabel, nodeAssignmentOptions, subnodeAssignmentOptions } from "../../rules/roster.js";
import { emergencySacBlock } from "./emergency-sac.js";

const EMPTY_FLAG = "—";
const CHANGES = { RANK: { title: "RANK CHANGE", empty: "Unassigned" }, FLAGS: { title: "FLAG CHANGE", empty: EMPTY_FLAG }, NAME: { title: "NAME CHANGE", empty: EMPTY_FLAG }, TITLE: { title: "TITLE CHANGE", empty: EMPTY_FLAG }, STATUS: { title: "STATUS CHANGE", empty: EMPTY_FLAG }, POST: { title: "POST CHANGE", empty: "None" } };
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

export function createPersonnelRoster({ paperwork, register, openEntry, rootEl, dialog, rpc, getAccess, refreshAccess, args, ranks = () => getAccess().assignableRanks, titles, kicker = "COMMAND // ACCESS LOG" }) {
  const bodyEl = part(rootEl, "roster-body");
  const statusEl = part(rootEl, "roster-status");
  const legendEl = part(rootEl, "flag-legend");
  let roster = [];
  let loadId = 0;

  const setStatus = writeTo(statusEl);
  const reloadNote = async () => await reloaded(load) ? "" : ` ${RELOAD_FAILED}`;
  const write = (name, values) => rpc(name, values).catch(reloadIfRefused(load));
  const displayName = (person) => personLabel(person.agent_name);
  const editableFlags = (person) => getAccess().assignableFlags.filter((flag) =>
    getAccess().ncfoRanks.includes(person.rank) || person.additional_flags.includes(flag));
  const assignableFlags = (person) => person.additional_flags.filter((flag) => editableFlags(person).includes(flag));
  const placements = (person, options, current) => options.filter(({ value }) => !value || value === current || person.nodes.includes(value));
  const renderFlags = (flags) => cell(flags.length ? flagTags(flags) : EMPTY_FLAG);
  const holdingsNote = (person, data, suffix = "") => {
    const holdings = [[data?.armory_items, "issued item"], [data?.work_orders, "open work order"], [data?.armory_requests, "pending depot request"], [data?.pending_requests, "pending budget request"], [data?.evidence, "evidence item"], [data?.cases, "open case"]].filter(([count]) => count > 0).map(([count, label]) => plural(count, label));
    return holdings.length ? ` ${displayName(person)} still has ${formatList(holdings)}${suffix}.` : "";
  };

  const choose = (person, name, values, empty) => createControl({ name, type: "select", className: "field-compact", options: [...asOptions(values), ...(!getAccess().ncfoRanks.includes(person.rank) ? [{ value: "", label: empty }] : [])], value: person[name] ?? "" }, { label: `${titleCase(name)} for ${displayName(person)}` });

  const dismissed = (person) => Boolean(register?.forMember(person.user_id).some((entry) => entry.kind === "DISMISSAL" && entry.in_effect));

  function statusBlock(person) {
    const access = getAccess();
    if (dismissed(person) && !person.active) return { type: "facts", items: [{ label: "Status", value: "Dismissed. Access returns only if the dismissal entry is closed.", wide: true }] };
    const fields = person.active && !dismissed(person) && access.ncfoRanks.includes(person.rank) ? [{ name: "reason", label: "Reason and when last on duty", type: "textarea", rows: 2, maxLength: 500, required: true }] : [];
    return { type: "form", heading: "Status", submitLabel: person.active ? "Set inactive" : "Reactivate", note: person.active ? `Set ${displayName(person)} inactive? ${access.text("command.personnel.dismiss")}` : `Reactivate ${displayName(person)}? Their rank and flags apply again.`, fields, onSubmit: (values) => saveStatus(person, values) };
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = cell(linkButton(displayName(person), `Access history for ${displayName(person)}`, () => void openHistory(person)));
      if (!person.active) agentCell.append(" ", tag(dismissed(person) ? { label: "DISMISSED", tone: "danger" } : { label: "INACTIVE", tone: "neutral" }));
      if (person.restriction) agentCell.append(" ", tag(restrictionTag(person.restriction)));
      const rankCell = cell(person.acting_sac ? "Acting Special Agent in Charge" : person.can_change_rank ? undefined : person.rank || "Unassigned");
      const titleCells = titles ? [cell(person.can_change_rank ? undefined : person.title || EMPTY_FLAG)] : [];
      const actionCell = element("td");
      if (person.can_change_rank) {
        const selects = [choose(person, "rank", getAccess().ncfoRanks.includes(person.rank) ? ranks().filter((rank) => getAccess().ncfoRanks.includes(rank)) : ranks(), "Unassigned"), ...(titles ? [choose(person, "title", titles(person), "None")] : [])];
        const save = button("Save rank", () => void saveRank(person, selects, save));
        [rankCell, ...titleCells].forEach((target, index) => target.append(selects[index]));
        actionCell.append(save);
      }

      const nodeCell = getAccess().ncfoRanks.includes(person.rank) ? cell(tag({ label: nodeAssignmentLabel(person.home_node), tone: person.home_node ? "case" : "neutral" })) : cell(EMPTY_FLAG);
      const subnodeCell = person.subnode_assignment ? cell(tag({ label: nodeAssignmentLabel(person.subnode_assignment), tone: "case" })) : cell(EMPTY_FLAG);
      row.append(agentCell, rankCell, ...titleCells);
      if (legendEl) row.append(nodeCell, subnodeCell, renderFlags([...new Set([...person.duty_flags, ...person.additional_flags])]));
      row.append(actionCell);
      return row;
    }));
  }

  async function load() {
    setStatus("Loading personnel…");
    const id = ++loadId;
    const rows = await rpc(legendEl ? "access_roster_with_nodes" : "access_roster", args);
    if (id !== loadId) return;
    roster = rows;
    if (legendEl) keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: tag(flagSpec(item.flag)), description: item.description })));
    render();
    setStatus("");
  }

  async function openHistory(person) {
    const access = getAccess();
    const data = await rpc("access_history", { p_target: person.user_id }).catch((error) => {
      if (access === getAccess()) setStatus(`Could not load access history. ${error.message}`);
    });
    if (!data || access !== getAccess() || !rootEl.checkVisibility()) return;
    const fields = [
      ...(person.can_rename ? [{ name: "agent_name", label: "Agent name", maxLength: 40, value: person.agent_name ?? "", required: true }] : []),
      ...(person.can_set_node ? [{ name: "home_node", label: "Home NODE", type: "select", value: person.home_node ?? "", options: placements(person, nodeAssignmentOptions, person.home_node) }] : []),
      ...(person.can_set_subnode ? [{ name: "subnode_assignment", label: "SUBNODE assignment", type: "select", value: person.subnode_assignment ?? "", options: placements(person, subnodeAssignmentOptions, person.subnode_assignment) }] : []),
      ...(person.can_set_flags && editableFlags(person).length ? [{ name: "flags", label: "Additional permissions retained across assignments", type: "checkboxes", value: assignableFlags(person), options: asOptions(editableFlags(person)) }] : []),
      ...(person.can_set_post ? [{ name: "post", label: "Leadership post", type: "select", value: person.post ?? "", options: [{ value: "", label: "None" }, ...access.leadershipPosts.filter((post) => post.assignable || post.key === person.post).map((post) => ({ value: post.key, label: postLabel(post) }))] }] : [])
    ];
    const history = {
      type: "notes",
      emptyText: "No rank, flag, name, or post changes recorded.",
      notes: data.map((entry) => ({
        title: entry.change === "FLAGS" && ["NODE assignment", "SUBNODE assignment"].includes(entry.reason) ? entry.reason.toUpperCase() : CHANGES[entry.change].title,
        text: [entry.old_value, entry.new_value].map((value) => value || CHANGES[entry.change].empty).join(" → "),
        addedAt: entry.created_at,
        author: entry.actor_id ? agentLabel(entry.actor_name) : "Database (manual edit)",
        meta: entry.reason
      }))
    };
    const appoint = register?.appointment(person);
    const entries = register?.forMember(person.user_id) ?? [];
    const blocks = [
      appoint && { type: "actions", actions: [appoint] },
      paperwork && access.ncfoRanks.includes(person.rank) && { type: "content", content: paperwork.contextBar("personnel", person.user_id, displayName(person)) },
      entries.length && { type: "notes", heading: "Register entries", notes: entries.map((entry) => ({
        title: entry.title, addedAt: entry.effective_at, author: entry.filer_name, meta: entry.authority,
        onOpen: () => openEntry(entry), openLabel: "Open " + entry.title
      })) },
      person.user_id === access.userId && refreshAccess && emergencySacBlock(access, { rpc, refreshAccess, dialog }),
      person.duty_flags?.length && { type: "facts", items: [{ label: "Inherited from current duties", value: person.duty_flags.join(", ") }] },
      fields.length && { type: "form", heading: "Personnel record", note: person.can_set_post ? access.text("command.personnel.post") : "", submitLabel: "Save record", fields, onSubmit: (values) => saveRecord(person, values) },
      person.can_set_status && statusBlock(person),
      ...restrictionBlocks(person)
    ].filter(Boolean);
    dialog.open({ kicker, title: displayName(person), blocks: [...blocks, { ...history, ...(blocks.length && { heading: "Access history" }) }] });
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

  async function saveRecord(person, { agent_name: name, flags, post, home_node: node, subnode_assignment: subnode }) {
    const nextNode = person.can_set_node ? node || null : person.home_node ?? null;
    const nextSubnode = person.can_set_subnode ? subnode || null : person.subnode_assignment ?? null;
    const changes = [
      person.can_rename && name !== (person.agent_name ?? "") && ["set_agent_name", { p_target_user_id: person.user_id, p_name: name }, "name changed"],
      (nextNode !== (person.home_node ?? null) || nextSubnode !== (person.subnode_assignment ?? null)) && ["set_node_assignments", { p_target_user_id: person.user_id, p_node: nextNode, p_subnode: nextSubnode }, "NODE assignments updated"],
      flags && !sameFlags(flags, assignableFlags(person)) && ["set_flags", { p_target_user_id: person.user_id, p_flags: flags }, "flags updated"],
      person.can_set_post && post !== (person.post ?? "") && ["set_post", { p_target_user_id: person.user_id, p_post: post || null }, "post updated"]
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
    if (sameRank && newTitle === (person.title ?? "")) return setStatus("No rank change to save.");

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
    awaiting: () => roster.filter(({ restriction }) => restriction?.can_review && !restriction.expired).length,
    has: (id) => roster.some((person) => person.user_id === id),
    open(id) {
      const person = roster.find((row) => row.user_id === id);
      if (person) return openHistory(person);
    },
    reset() {
      loadId += 1;
      roster = [];
      bodyEl.replaceChildren();
      legendEl?.replaceChildren();
      setStatus("");
    }
  };
}
