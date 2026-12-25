import { compose, element, gauge, toned } from "./dom.js";
import { historyBlock, renderBlock } from "./dialog.js";
import { showField } from "./forms.js";
import { postLabel } from "../access.js";
import { agentLabel, asOptions, formatList, personLabel, plural } from "../rules/format.js";
import { getRelativeLabel, getWorldDateTimeLabel } from "../rules/dates.js";
import { nodeAssignmentOptions, subnodeAssignmentOptions } from "../rules/roster.js";

const RESTRICTION_KINDS = { EMERGENCY: "Emergency suspension", REVIEW: "Terminal access restricted pending review" };
const REVIEW_WINDOW = 86_400_000;
const HOLDINGS = [["armory_items", "issued item"], ["work_orders", "open work order"], ["armory_requests", "pending depot request"], ["pending_requests", "pending budget request"], ["evidence", "evidence item"], ["cases", "open case"], ["missions", "open mission"], ["agreements", "agreement"], ["shifts", "training shift"]];
const NO_CHANGE = "No changes to save.";
const nameOf = (person) => personLabel(person.agent_name);
const sameFlags = (a, b) => [...a].sort().join() === [...b].sort().join();
const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const panel = (block) => renderBlock({ type: "form", ...block });

const separatedBy = (kind, entries) => entries.some((entry) => entry.kind === kind && entry.in_effect);

export function standingTags(person, entries) {
  const { active, restriction } = person;
  return [
    ...(!active ? [separatedBy("DISMISSAL", entries) ? { label: "DISMISSED", tone: "danger" } : { label: separatedBy("RESIGNATION", entries) ? "RESIGNED" : "INACTIVE", tone: "neutral" }] : []),
    ...(restriction ? [restriction.expired ? { label: "RESTRICTION EXPIRED", tone: "warning" } : { label: restriction.kind === "EMERGENCY" ? "SUSPENDED" : "RESTRICTED", tone: "danger" }] : [])
  ];
}

export function reviewClock(restriction) {
  const left = Date.parse(restriction.review_due) - Date.now();
  return toned(compose("div", "callout review-clock",
    element("span", "data-label", restriction.expired ? "Review deadline passed" : `Review due ${getRelativeLabel(restriction.review_due)}`),
    gauge(Math.min(REVIEW_WINDOW, Math.max(0, REVIEW_WINDOW - left)), REVIEW_WINDOW),
    element("b", "", getWorldDateTimeLabel(restriction.review_due))
  ), restriction.expired ? "warning" : "danger");
}

export function createPersonnelRecord({ rpc, getAccess }) {
  const ranked = (person) => getAccess().ncfoRanks.includes(person.rank);
  const rankOptions = (person, ranks = getAccess().assignableRanks) => ranked(person)
    ? asOptions(ranks.filter((rank) => getAccess().ncfoRanks.includes(rank)))
    : [...asOptions(ranks), { value: "", label: "Unassigned" }];
  const editableFlags = (person) => getAccess().assignableFlags.filter((flag) => ranked(person) || person.additional_flags.includes(flag));
  const heldFlags = (person) => person.additional_flags.filter((flag) => editableFlags(person).includes(flag));
  const placements = (person, options, current) => options.filter(({ value }) => !value || value === current || person.nodes.includes(value));
  const holdingsNote = (person, data, suffix = "") => {
    const held = HOLDINGS.filter(([key]) => data?.[key] > 0).map(([key, label]) => plural(data[key], label));
    return held.length ? ` ${nameOf(person)} still has ${formatList(held)}${suffix}. Reassign open work under Assignments on this file.` : "";
  };

  async function saveRank(person, { rank, title = person.title ?? "", reason }) {
    const sameRank = rank === (person.rank ?? "");
    if (sameRank && title === (person.title ?? "")) throw new Error(NO_CHANGE);
    const result = await rpc("set_rank", { p_target_user_id: person.user_id, p_rank: rank || null, p_title: getAccess().ncpdRanks.includes(rank) && title || null, ...(reason && { p_reason: reason }) });
    return `${sameRank ? "Title updated" : `Rank ${rank ? "updated" : "cleared"}`} for ${nameOf(person)}.${holdingsNote(person, result, rank && person.active ? " the new rank does not allow" : "")}`;
  }

  async function saveStatus(person, { reason } = {}) {
    const data = await rpc("set_active", { p_target_user_id: person.user_id, p_active: !person.active, ...(reason && { p_reason: reason }) });
    return `${nameOf(person)} ${person.active ? "set inactive" : "reactivated"}.${holdingsNote(person, data)}`;
  }

  async function saveRecord(person, { agent_name: name, flags, post, subnode_post: subnodePost = person.subnode_post ?? "", home_node: node, subnode_assignment: subnode }) {
    const target = { p_target_user_id: person.user_id };
    const nextNode = person.can_set_node ? node || null : person.home_node ?? null;
    const nextSubnode = person.can_set_subnode ? subnode || null : person.subnode_assignment ?? null;
    const changes = [
      person.can_rename && name !== (person.agent_name ?? "") && ["set_agent_name", { p_name: name }, "name changed"],
      (nextNode !== (person.home_node ?? null) || nextSubnode !== (person.subnode_assignment ?? null)) && ["set_node_assignments", { p_node: nextNode, p_subnode: nextSubnode }, "NODE assignments updated"],
      flags && !sameFlags(flags, heldFlags(person)) && ["set_flags", { p_flags: flags }, "flags updated"],
      person.can_set_post && post !== (person.post ?? "") && ["set_post", { p_post: post || null }, "post updated"],
      person.can_set_post && subnodePost !== (person.subnode_post ?? "") && ["set_post", { p_post: subnodePost || null, p_subnode: true }, "SUBNODE post updated"]
    ].filter(Boolean);
    if (!changes.length) throw new Error(NO_CHANGE);
    const saved = [];
    let failure;
    for (const [write, args, label] of changes) {
      try {
        await rpc(write, { ...target, ...args });
        saved.push(label);
      } catch (error) {
        if (!saved.length) throw error;
        failure = error;
        break;
      }
    }
    return `${sentence(formatList(saved))} for ${personLabel(name || person.agent_name)}.${failure ? ` Could not save the rest: ${failure.message}` : ""}`;
  }

  function rankBlock(person, { ranks, titles, update }) {
    if (!person.can_change_rank) return null;
    return panel({
      heading: "Rank", submitLabel: "Save rank", note: ranked(person) ? getAccess().text("command.personnel.rank") : "",
      fields: [
        { name: "rank", label: "Rank", type: "select", value: person.rank ?? "", options: rankOptions(person, ranks) },
        ...(titles ? [{ name: "title", label: "Title", type: "select", value: person.title ?? "", options: [...asOptions(titles), { value: "", label: "None" }] }] : []),
        { name: "reason", label: "Reason", maxLength: 1000, required: true, wide: true }
      ],
      onChange: ({ rank }, form) => showField(form, "reason", getAccess().ncfoRanks.includes(rank) || ranked(person)),
      onSubmit: update((values) => saveRank(person, values))
    });
  }

  function recordBlock(person, update) {
    const access = getAccess();
    const placeField = (name, label, options) => ({ name, label, type: "select", value: person[name] ?? "", options: placements(person, options, person[name]) });
    const postField = (name, label, subnode) => ({ name, label, type: "select", value: person[name] ?? "", options: [{ value: "", label: "None" }, ...access.leadershipPosts.filter((post) => Boolean(post.subnode) === subnode && (post.assignable || post.key === person[name])).map((post) => ({ value: post.key, label: postLabel(post) }))] });
    const fields = [
      ...(person.can_rename ? [{ name: "agent_name", label: "Agent name", maxLength: 40, value: person.agent_name ?? "", required: true, wide: true }] : []),
      ...(person.can_set_node ? [placeField("home_node", "Home NODE", nodeAssignmentOptions)] : []),
      ...(person.can_set_subnode ? [placeField("subnode_assignment", "SUBNODE assignment", subnodeAssignmentOptions)] : []),
      ...(person.can_set_post ? [postField("post", "Leadership post", false), ...(access.leadershipPosts.some((post) => post.subnode) ? [postField("subnode_post", "SUBNODE post", true)] : [])] : []),
      ...(person.can_set_flags && editableFlags(person).length ? [{ name: "flags", label: "Additional permissions retained across assignments", type: "checkboxes", value: heldFlags(person), options: asOptions(editableFlags(person)), wide: true }] : [])
    ];
    return fields.length > 0 && panel({ heading: "Assignment and permissions", note: person.can_set_post ? access.text("command.personnel.post") : "", submitLabel: "Save record", fields, onSubmit: update((values) => saveRecord(person, values)) });
  }

  function statusBlock(person, entries, update) {
    const access = getAccess();
    if (!person.can_set_status) return null;
    const dismissed = separatedBy("DISMISSAL", entries);
    if (dismissed && !person.active) return renderBlock({ type: "facts", heading: "Status", items: [{ label: "Status", value: "Dismissed. Access is restored only if the dismissal is set aside and its register entry closed (SOP F.5.3).", wide: true }] });
    return panel({
      heading: "Status", submitLabel: person.active ? "Set inactive" : "Reactivate",
      note: person.active ? access.text("command.personnel.dismiss") : separatedBy("RESIGNATION", entries) ? "The agent returns as a Probationary Agent in ACADEMY (SOP F.5.3)." : "The agent’s rank and flags apply again (SOP F.4.3).",
      fields: person.active && !dismissed && ranked(person) ? [{ name: "reason", label: "Reason and when last on duty", type: "textarea", rows: 2, maxLength: 500, required: true }] : [],
      onSubmit: update((values) => saveStatus(person, values))
    });
  }

  function restrictionBlocks(person, update) {
    const { restriction } = person;
    const save = (name, argsOf, done) => update(async (values) => {
      await rpc(name, argsOf(values));
      return `${done} for ${nameOf(person)}.`;
    });
    if (!restriction) {
      const kinds = [person.can_restrict && "EMERGENCY", person.can_restrict_review && "REVIEW"].filter(Boolean);
      return kinds.length ? [panel({ heading: "Restrict access", submitLabel: "Restrict access", note: getAccess().text("command.personnel.restrict"), fields: [
        { name: "kind", label: "Restriction", type: "select", value: kinds[0], options: kinds.map((value) => ({ value, label: RESTRICTION_KINDS[value] })) },
        { name: "scope", label: "Scope", value: "Terminal access", maxLength: 200 },
        { name: "grounds", label: "Grounds: the specific facts, shown to the agent", type: "textarea", rows: 3, maxLength: 1000, required: true },
        { name: "withhold", label: "Safety reason to withhold the grounds for now (optional)", maxLength: 500, wide: true }
      ], onSubmit: save("access_restrict", (values) => ({ p_target: person.user_id, p_kind: values.kind, p_grounds: values.grounds, p_scope: values.scope, p_withhold: values.withhold || null }), "Access restricted") })] : [];
    }
    const decisions = [{ value: "LIFT", label: restriction.expired ? "Record the expiry" : "Lift the restriction" }, ...(!restriction.expired ? [{ value: "CONTINUE", label: "Continue for 24 hours" }] : [])];
    const reviews = restriction.notes.map((note) => ({ ...note, title: note.details?.decision ?? "Review", meta: [note.details?.response && `Member's response: ${note.details.response}`, note.details?.next_review && `Next review ${getWorldDateTimeLabel(note.details.next_review)}`].filter(Boolean).join(" · ") }));
    return [
      renderBlock({ type: "facts", heading: "Access restriction", items: [
        { label: "Restriction", value: RESTRICTION_KINDS[restriction.kind] },
        { label: "Scope", value: restriction.scope },
        { label: "Imposed", value: `${getWorldDateTimeLabel(restriction.imposed_at)} by ${agentLabel(restriction.imposer_name)}` },
        { label: "Grounds", value: restriction.grounds, wide: true },
        ...(restriction.withheld ? [{ label: "Grounds withheld from the agent", value: restriction.withheld, wide: true }] : [])
      ] }),
      restriction.can_review && panel({ heading: "Review", submitLabel: "Record review", note: getAccess().text("command.personnel.review"), fields: [
        { name: "decision", label: "Decision", type: "select", value: decisions[0].value, options: decisions, wide: true },
        { name: "reasons", label: "Reasons", type: "textarea", rows: 3, maxLength: 1000, required: true },
        { name: "response", label: "Agent's response, if any", type: "textarea", rows: 2, maxLength: 1000 },
        ...(restriction.withheld ? [{ name: "disclose", label: "Notice", type: "checkboxes", value: [], options: [{ value: "yes", label: "The risk has passed: show the grounds to the agent" }] }] : [])
      ], onSubmit: save("access_review", (values) => ({ p_id: restriction.id, p_decision: values.decision, p_reasons: values.reasons, p_response: values.response || null, p_disclose: Boolean(values.disclose?.length) }), "Review recorded") }),
      reviews.length > 0 && historyBlock("REVIEWS", reviews)
    ].filter(Boolean);
  }

  return {
    ranked,
    rankOptions,
    saveRank,
    draw: (person, { entries, update, ...choices }) => ({
      record: [
        person.duty_flags?.length && renderBlock({ type: "facts", items: [{ label: "Inherited from current duties", value: person.duty_flags.join(", ") }] }),
        rankBlock(person, { ...choices, update }), recordBlock(person, update), statusBlock(person, entries, update)
      ].filter(Boolean),
      access: restrictionBlocks(person, update)
    })
  };
}
