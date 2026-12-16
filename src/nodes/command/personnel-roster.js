import { button, cell, element, flagSpec, flagTags, keyList, linkButton, part, tag, writeTo } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { attempt } from "../../ui/forms.js";
import { RELOAD_FAILED, reloadIfRefused, reloaded } from "../../db.js";
import { postLabel } from "../../access.js";
import { agentLabel, asOptions, formatList, personLabel, plural, titleCase } from "../../rules/format.js";

const EMPTY_FLAG = "—";
const CHANGES = { RANK: { title: "RANK CHANGE", empty: "Unassigned" }, FLAGS: { title: "FLAG CHANGE", empty: EMPTY_FLAG }, NAME: { title: "NAME CHANGE", empty: EMPTY_FLAG }, TITLE: { title: "TITLE CHANGE", empty: EMPTY_FLAG }, STATUS: { title: "STATUS CHANGE", empty: EMPTY_FLAG }, POST: { title: "POST CHANGE", empty: "None" } };
const sameFlags = (a, b) => [...a].sort().join() === [...b].sort().join();

export function createPersonnelRoster({ rootEl, dialog, rpc, getAccess, args, ranks = () => getAccess().assignableRanks, titles, kicker = "COMMAND // ACCESS LOG" }) {
  const bodyEl = part(rootEl, "roster-body");
  const statusEl = part(rootEl, "roster-status");
  const legendEl = part(rootEl, "flag-legend");
  let roster = [];

  const setStatus = writeTo(statusEl);
  const reloadNote = async () => await reloaded(load) ? "" : ` ${RELOAD_FAILED}`;
  const write = (name, values) => rpc(name, values).catch(reloadIfRefused(load));
  const displayName = (person) => personLabel(person.agent_name);
  const assignableFlags = (person) => person.flags.filter((flag) => getAccess().assignableFlags.includes(flag));
  const renderFlags = (flags) => cell(flags.length ? flagTags(flags) : EMPTY_FLAG);
  const holdingsNote = (person, data, suffix = "") => {
    const holdings = [[data?.armory_items, "issued item"], [data?.work_orders, "open work order"], [data?.armory_requests, "pending depot request"], [data?.pending_requests, "pending budget request"]].filter(([count]) => count > 0).map(([count, label]) => plural(count, label));
    return holdings.length ? ` ${displayName(person)} still has ${formatList(holdings)}${suffix}.` : "";
  };

  const choose = (person, name, values, empty) => createControl({ name, type: "select", className: "field-compact", options: [...asOptions(values), { value: "", label: empty }], value: person[name] ?? "" }, { label: `${titleCase(name)} for ${displayName(person)}` });

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = cell(linkButton(displayName(person), `Access history for ${displayName(person)}`, () => void openHistory(person)));
      if (!person.active) agentCell.append(" ", tag({ label: "INACTIVE", tone: "neutral" }));
      const rankCell = cell(person.can_change_rank ? undefined : person.rank || "Unassigned");
      const titleCells = titles ? [cell(person.can_change_rank ? undefined : person.title || EMPTY_FLAG)] : [];
      const actionCell = element("td");
      if (person.can_change_rank) {
        const selects = [choose(person, "rank", ranks(), "Unassigned"), ...(titles ? [choose(person, "title", titles(person), "None")] : [])];
        const save = button("Save rank", () => void saveRank(person, selects, save));
        [rankCell, ...titleCells].forEach((target, index) => target.append(selects[index]));
        actionCell.append(save);
      }

      row.append(agentCell, rankCell, ...titleCells, ...(legendEl ? [renderFlags(person.flags)] : []), actionCell);
      return row;
    }));
  }

  async function load() {
    setStatus("Loading personnel…");
    roster = await rpc("access_roster", args);
    if (legendEl) keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: tag(flagSpec(item.flag)), description: item.description })));
    render();
    setStatus("");
  }

  async function openHistory(person) {
    const data = await rpc("access_history", { p_target: person.user_id }).catch((error) => void setStatus(`Could not load access history. ${error.message}`));
    if (!data) return;
    const fields = [
      ...(person.can_rename ? [{ name: "agent_name", label: "Agent name", maxLength: 40, value: person.agent_name ?? "", required: true }] : []),
      ...(person.can_set_flags ? [{ name: "flags", label: "Flags", type: "checkboxes", value: assignableFlags(person), options: asOptions(getAccess().assignableFlags) }] : []),
      ...(person.can_set_post ? [{ name: "post", label: "Leadership post", type: "select", value: person.post ?? "", options: [{ value: "", label: "None" }, ...getAccess().leadershipPosts.map((post) => ({ value: post.key, label: postLabel(post) }))] }] : [])
    ];
    const history = {
      type: "notes",
      emptyText: "No rank, flag, name, or post changes recorded.",
      notes: data.map((entry) => ({
        title: CHANGES[entry.change].title,
        text: [entry.old_value, entry.new_value].map((value) => value || CHANGES[entry.change].empty).join(" → "),
        addedAt: entry.created_at,
        author: entry.actor_id ? agentLabel(entry.actor_name) : "Database (manual edit)"
      }))
    };
    const blocks = [
      fields.length && { type: "form", heading: "Personnel record", submitLabel: "Save record", fields, onSubmit: (values) => saveRecord(person, values) },
      person.can_set_status && { type: "form", heading: "Status", submitLabel: person.active ? "Set inactive" : "Reactivate", note: person.active ? `Set ${displayName(person)} inactive? They lose all Terminal access; rank and flags stay on record.` : `Reactivate ${displayName(person)}? Their rank and flags apply again.`, fields: [], onSubmit: () => saveStatus(person) }
    ].filter(Boolean);
    dialog.open({ kicker, title: displayName(person), blocks: [...blocks, { ...history, ...(blocks.length && { heading: "Access history" }) }] });
  }

  async function saveStatus(person) {
    const data = await write("set_active", { p_target_user_id: person.user_id, p_active: !person.active });
    dialog.close();
    setStatus(`${displayName(person)} ${person.active ? "set inactive" : "reactivated"}.${holdingsNote(person, data)}${await reloadNote()}`);
  }

  async function saveRecord(person, { agent_name: name, flags, post }) {
    const changes = [
      person.can_rename && name !== (person.agent_name ?? "") && ["set_agent_name", { p_target_user_id: person.user_id, p_name: name }, "name changed"],
      person.can_set_flags && !sameFlags(flags, assignableFlags(person)) && ["set_flags", { p_target_user_id: person.user_id, p_flags: flags }, "flags updated"],
      person.can_set_post && post !== (person.post ?? "") && ["set_post", { p_target_user_id: person.user_id, p_post: post || null }, "post updated"]
    ].filter(Boolean);
    if (!changes.length) throw new Error("No changes to save.");
    const saved = [];
    let failure;
    try {
      for (const [name, args, label] of changes) await write(name, args).then((result) => saved.push(result?.replaced ? `${label} (replacing ${personLabel(result.replaced)})` : label));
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

    const saved = await attempt([saveButton, ...selects], setStatus, `Saving rank for ${displayName(person)}…`, "Could not update the rank.", () => write("set_rank", { p_target_user_id: person.user_id, p_rank: newRank || null, ...(titles && { p_title: newTitle || null }) }));
    if (!saved) return;
    const reminder = holdingsNote(person, saved.result, newRank && person.active ? " the new rank does not allow" : "");
    setStatus(`${sameRank ? "Title updated" : `Rank ${newRank ? "updated" : "cleared"}`}.${reminder}${await reloadNote()}`);
  }

  return {
    load,
    reset() {
      roster = [];
      bodyEl.replaceChildren();
      legendEl?.replaceChildren();
      setStatus("");
    }
  };
}
