import { button, cell, element, flagTags, keyList, linkButton, part } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { RELOAD_FAILED, notifyDiscord, reloaded } from "../../db.js";
import { formatList, plural } from "../../rules/format.js";

const EMPTY_FLAG = "—";
const CHANGES = { RANK: { title: "RANK CHANGE", empty: "Unassigned" }, FLAGS: { title: "FLAG CHANGE", empty: EMPTY_FLAG }, NAME: { title: "NAME CHANGE", empty: EMPTY_FLAG } };
const sameFlags = (a, b) => [...a].sort().join() === [...b].sort().join();
const notified = (sent) => `Discord notification ${sent ? "sent." : "could not be sent."}`;

export function createPersonnelRoster({ rootEl, dialog, getSupabaseClient, rpc, getAccess }) {
  const bodyEl = part(rootEl, "roster-body");
  const statusEl = part(rootEl, "roster-status");
  const legendEl = part(rootEl, "flag-legend");
  let roster = [];

  const setStatus = (message) => { statusEl.textContent = message; };
  const nameOf = (userId) => roster.find((person) => person.user_id === userId)?.agent_name;
  const displayName = (person) => person.agent_name || "Unnamed agent";
  const assignableFlags = (person) => person.flags.filter((flag) => getAccess().assignableFlags.includes(flag));
  const notifyAccessChange = (logId) => notifyDiscord(getSupabaseClient(), "access-change-discord-notify", { log_id: logId });
  const renderFlags = (flags) => cell(flags.length ? flagTags(flags) : EMPTY_FLAG);

  function rankSelect(person) {
    const options = [...getAccess().assignableRanks.map((rank) => ({ value: rank, label: rank })), { value: "", label: "Unassigned" }];
    const field = { name: "rank", type: "select", className: "field-compact", options, value: person.rank ?? "" };
    return createControl(field, { label: `Rank for ${displayName(person)}` });
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = cell(linkButton(displayName(person), `Access history for ${displayName(person)}`, () => void openHistory(person)));
      const rankCell = cell(person.can_change_rank ? undefined : person.rank || "Unassigned");
      const actionCell = element("td");
      if (person.can_change_rank) {
        const select = rankSelect(person);
        const save = button("Save rank", () => void saveRank(person, select, save));
        rankCell.append(select);
        actionCell.append(save);
      }

      row.append(agentCell, rankCell, renderFlags(person.flags), actionCell);
      return row;
    }));
  }

  async function load() {
    setStatus("Loading personnel…");
    roster = await rpc("access_roster");
    keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: item.flag, description: item.description })));
    render();
    setStatus(`${plural(roster.length, "personnel record")} loaded.`);
  }

  async function openHistory(person) {
    const { data, error } = await getSupabaseClient()
      .from("access_log")
      .select("created_at, actor_id, change, old_value, new_value")
      .eq("target_id", person.user_id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return setStatus(`Could not load access history. ${error.message}`);
    const fields = [
      ...(person.can_rename ? [{ name: "agent_name", label: "Agent name", maxLength: 40, value: person.agent_name ?? "", required: true }] : []),
      ...(person.can_set_flags ? [{ name: "flags", label: "Flags", type: "checkboxes", value: assignableFlags(person), options: getAccess().assignableFlags.map((flag) => ({ value: flag, label: flag })) }] : [])
    ];
    const history = {
      type: "notes",
      emptyText: "No rank, flag, or name changes recorded.",
      notes: data.map((entry) => ({
        title: CHANGES[entry.change].title,
        text: [entry.old_value, entry.new_value].map((value) => value || CHANGES[entry.change].empty).join(" → "),
        addedAt: entry.created_at,
        author: entry.actor_id ? (nameOf(entry.actor_id) || "Unknown agent") : "Database (manual edit)"
      }))
    };
    dialog.open({
      kicker: "COMMAND // ACCESS LOG",
      title: displayName(person),
      blocks: fields.length ? [
        { type: "form", heading: "Personnel record", submitLabel: "Save record", fields, onSubmit: (values) => saveRecord(person, values) },
        { ...history, heading: "Access history" }
      ] : [history]
    });
  }

  async function saveRecord(person, { agent_name: name, flags }) {
    const changes = [
      person.can_rename && name !== (person.agent_name ?? "") && ["set_agent_name", { p_target_user_id: person.user_id, p_name: name }, "name changed"],
      person.can_set_flags && !sameFlags(flags, assignableFlags(person)) && ["set_flags", { p_target_user_id: person.user_id, p_flags: flags }, "flags updated"]
    ].filter(Boolean);
    if (!changes.length) throw new Error("No changes to save.");
    const saved = [];
    let failure;
    try {
      for (const [name, args, label] of changes) saved.push({ label, logId: (await rpc(name, args))?.log_id });
    } catch (error) {
      if (!saved.length) throw error;
      failure = error;
    }
    dialog.close();
    const fresh = await reloaded(load);
    const sent = (await Promise.all(saved.map(({ logId }) => notifyAccessChange(logId)))).every(Boolean);
    const summary = saved.map(({ label }) => label).join(" and ");
    setStatus(`${summary[0].toUpperCase()}${summary.slice(1)} for ${displayName({ agent_name: name || person.agent_name })}. ${notified(sent)}${failure ? ` Could not save the rest: ${failure.message}` : ""}${fresh ? "" : ` ${RELOAD_FAILED}`}`);
  }

  async function saveRank(person, select, saveButton) {
    const newRank = select.value;
    if (newRank === (person.rank ?? "")) return setStatus("No rank change to save.");

    saveButton.disabled = true;
    select.disabled = true;
    setStatus(`Saving rank for ${displayName(person)}…`);
    let data;
    try {
      data = await rpc("set_rank", { p_target_user_id: person.user_id, p_rank: newRank || null });
    } catch (error) {
      console.error(error);
      saveButton.disabled = false;
      select.disabled = false;
      return setStatus(`Could not update the rank. ${error.message ?? "Try again."}`);
    }
    const fresh = await reloaded(load);
    const sent = await notifyAccessChange(data?.log_id);
    const holdings = [[data?.armory_items, "issued item"], [data?.work_orders, "open work order"], [data?.armory_requests, "pending depot request"], [data?.pending_requests, "pending budget request"]].filter(([count]) => count > 0).map(([count, label]) => plural(count, label));
    const reminder = holdings.length ? ` ${displayName(person)} still has ${formatList(holdings)}${newRank ? " the new rank does not allow" : ""}.` : "";
    setStatus(`Rank ${newRank ? "updated" : "cleared"}. ${notified(sent)}${reminder}${fresh ? "" : ` ${RELOAD_FAILED}`}`);
  }

  return {
    load,
    stats: () => [["On record", roster.length]],
    reset() {
      roster = [];
      bodyEl.replaceChildren();
      legendEl.replaceChildren();
      setStatus("");
    }
  };
}
