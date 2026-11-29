import { button, cell, element, keyList, linkButton, part, tagList } from "../../ui/dom.js";
import { createControl } from "../../ui/fields.js";
import { unwrap } from "../../db.js";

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
    const td = element("td");
    td.append(tagList(flags.map((flag) => ({ label: flag, tone: "case", title: descriptions.get(flag) }))));
    return td;
  }

  function rankSelect(person) {
    const options = getAccess().assignableRanks.map((rank) => ({ value: rank, label: rank }));
    if (!person.rank) options.unshift({ value: "", label: "Unassigned" });
    const field = { name: "rank", type: "select", className: "field-compact", options, value: person.rank ?? "" };
    return createControl(field, { label: `Rank for ${person.agent_name || "unnamed agent"}` });
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = element("td");
      agentCell.append(linkButton(displayName(person), `Access history for ${person.agent_name || "unnamed agent"}`, () => void openHistory(person)));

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
    if (error) {
      setStatus(`Could not load access history. ${error.message}`);
      return;
    }
    dialog.open({
      kicker: "LIBRARY // ACCESS LOG",
      title: displayName(person),
      blocks: [{
        type: "notes",
        emptyText: "No rank or flag changes have been recorded.",
        notes: (data ?? []).map((entry) => ({
          title: entry.change === "RANK" ? "RANK CHANGE" : "FLAG CHANGE",
          text: `${entry.old_value || EMPTY_FLAG} → ${entry.new_value || EMPTY_FLAG}`,
          addedAt: entry.created_at,
          author: entry.actor_id ? (nameOf(entry.actor_id) || "Unknown agent") : "Database (manual edit)"
        }))
      }]
    });
  }

  async function saveRank(person, select, saveButton) {
    const newRank = select.value;
    if (!newRank || newRank === person.rank) {
      setStatus("No rank change to save.");
      return;
    }

    saveButton.disabled = true;
    select.disabled = true;
    setStatus(`Saving rank for ${person.agent_name || "this agent"}…`);
    const client = getSupabaseClient();
    try {
      const data = await unwrap(client.rpc("set_rank", { p_target_user_id: person.user_id, p_rank: newRank }));
      await load();

      const { error: notifyError } = await client.functions.invoke("access-change-discord-notify", {
        body: { log_id: data?.log_id }
      });
      if (notifyError) console.error("Rank updated, but the Discord notification failed", notifyError);
      setStatus(notifyError ? "Rank updated, but the Discord notification could not be sent." : "Rank updated and sent to Discord.");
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
