import { button, cell, element, keyList, linkButton, part, tagList } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { unwrap } from "../../db.js";
import { plural } from "../../rules/format.js";

const EMPTY_FLAG = "—";

export function createPersonnelRoster({ rootEl, dialog, getSupabaseClient, getAccess }) {
  const bodyEl = part(rootEl, "roster-body");
  const statusEl = part(rootEl, "roster-status");
  const legendEl = part(rootEl, "flag-legend");
  let roster = [];

  const setStatus = (message) => { statusEl.textContent = message; };
  const nameOf = (userId) => roster.find((person) => person.user_id === userId)?.agent_name;
  const displayName = (person) => person.agent_name || "Unnamed agent";

  function renderFlags(flags) {
    if (!flags.length) return cell(EMPTY_FLAG);
    const descriptions = new Map(getAccess().flagCatalog.map((item) => [item.flag, item.description]));
    return cell(tagList(flags.map((flag) => ({ label: flag, tone: "case", title: descriptions.get(flag) }))));
  }

  function rankSelect(person) {
    const options = [...getAccess().assignableRanks.map((rank) => ({ value: rank, label: rank })), { value: "", label: "Unassigned" }];
    const field = { name: "rank", type: "select", className: "field-compact", options, value: person.rank ?? "" };
    return createControl(field, { label: `Rank for ${person.agent_name || "unnamed agent"}` });
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = cell(linkButton(displayName(person), `Access history for ${person.agent_name || "unnamed agent"}`, () => void openHistory(person)));
      const rankCell = cell(person.can_change_rank ? undefined : person.rank || "Unassigned");
      const actionCell = element("td");
      if (person.can_change_rank) {
        const select = rankSelect(person);
        const save = button("Save rank", () => void saveRank(person, select, save));
        rankCell.append(select);
        actionCell.append(save);
      }

      row.append(agentCell, rankCell, renderFlags(person.flags ?? []), actionCell);
      return row;
    }));
  }

  async function load() {
    setStatus("Loading personnel…");
    const data = await unwrap(getSupabaseClient().rpc("access_roster"));
    roster = Array.isArray(data) ? data : [];
    keyList(legendEl, getAccess().flagCatalog.map((item) => ({ term: item.flag, description: item.description })));
    render();
    setStatus(`${roster.length} personnel records loaded.`);
  }

  async function openHistory(person) {
    const { data, error } = await getSupabaseClient()
      .from("access_log")
      .select("created_at, actor_id, change, old_value, new_value")
      .eq("target_id", person.user_id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return setStatus(`Could not load access history. ${error.message}`);
    dialog.open({
      kicker: "LIBRARY // ACCESS LOG",
      title: displayName(person),
      blocks: [{
        type: "notes",
        emptyText: "No rank or flag changes recorded.",
        notes: (data ?? []).map((entry) => ({
          title: entry.change === "RANK" ? "RANK CHANGE" : "FLAG CHANGE",
          text: [entry.old_value, entry.new_value].map((value) => value || (entry.change === "RANK" ? "Unassigned" : EMPTY_FLAG)).join(" → "),
          addedAt: entry.created_at,
          author: entry.actor_id ? (nameOf(entry.actor_id) || "Unknown agent") : "Database (manual edit)"
        }))
      }]
    });
  }

  async function saveRank(person, select, saveButton) {
    const newRank = select.value;
    if (newRank === (person.rank ?? "")) return setStatus("No rank change to save.");

    saveButton.disabled = true;
    select.disabled = true;
    setStatus(`Saving rank for ${person.agent_name || "this agent"}…`);
    const client = getSupabaseClient();
    try {
      const data = await unwrap(client.rpc("set_rank", { p_target_user_id: person.user_id, p_rank: newRank || null }));
      await load();

      const { error: notifyError } = await client.functions.invoke("access-change-discord-notify", {
        body: { log_id: data?.log_id }
      });
      if (notifyError) console.error("Access Discord notification failed", notifyError);
      const holdings = newRank ? [] : [[data?.armory_items, "armory item"], [data?.pending_requests, "pending budget request"]].filter(([count]) => count > 0).map(([count, label]) => plural(count, label));
      const reminder = holdings.length ? ` ${person.agent_name || "This agent"} still has ${holdings.join(" and ")}.` : "";
      setStatus(`Rank ${newRank ? "updated" : "cleared"}. Discord notification ${notifyError ? "could not be sent." : "sent."}${reminder}`);
    } catch (error) {
      console.error(error);
      setStatus(`Could not update the rank. ${error.message ?? "Try again."}`);
      saveButton.disabled = false;
      select.disabled = false;
    }
  }

  return {
    load,
    reset() {
      roster = [];
      bodyEl.replaceChildren();
      legendEl.replaceChildren();
      setStatus("");
    }
  };
}
