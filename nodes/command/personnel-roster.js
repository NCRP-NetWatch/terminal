import { button, element, linkButton } from "../dom.js";

const EMPTY_FLAG = "—";

export function createPersonnelRoster({ contentEl, notesDialog, getSupabaseClient, getAccess }) {
  const bodyEl = contentEl.querySelector("[data-roster-body]");
  const statusEl = contentEl.querySelector("[data-roster-status]");
  const legendEl = contentEl.querySelector("[data-flag-legend]");
  let roster = [];

  const setStatus = (message) => { statusEl.textContent = message; };
  const nameOf = (userId) => roster.find((person) => person.user_id === userId)?.agent_name;
  const displayName = (person) => person.agent_name || "Unnamed agent";

  function renderLegend() {
    legendEl.replaceChildren(...getAccess().flagCatalog.map((item) => {
      const wrapper = element("div", "key-item");
      wrapper.append(element("dt", "", item.flag), element("dd", "", item.description));
      return wrapper;
    }));
  }

  function renderFlags(flags) {
    const td = element("td");
    if (!flags.length) {
      td.textContent = EMPTY_FLAG;
      return td;
    }
    const descriptions = new Map(getAccess().flagCatalog.map((item) => [item.flag, item.description]));
    const tags = element("ul", "tag-list");
    for (const flag of flags) {
      const tag = element("li", "tag", flag);
      tag.dataset.tone = "case";
      if (descriptions.has(flag)) tag.title = descriptions.get(flag);
      tags.append(tag);
    }
    td.append(tags);
    return td;
  }

  function renderRankCell(person) {
    const td = element("td");
    if (!person.can_change_rank) {
      td.textContent = person.rank || "Unassigned";
      return { cell: td };
    }

    const select = element("select", "field-compact");
    select.name = "rank";
    select.autocomplete = "off";
    select.setAttribute("aria-label", `Rank for ${person.agent_name || "unnamed agent"}`);
    if (!person.rank) select.append(new Option("Unassigned", "", true, true));
    for (const rank of getAccess().assignableRanks) select.append(new Option(rank, rank, false, rank === person.rank));
    td.append(select);
    return { cell: td, select };
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = element("tr");
      const agentCell = element("td");
      agentCell.append(linkButton(displayName(person), `Access history for ${person.agent_name || "unnamed agent"}`, () => void openHistory(person)));

      const { cell: rankCell, select } = renderRankCell(person);
      const actionCell = element("td");
      if (select) {
        const save = button("Save rank", () => void saveRank(person, select, save));
        actionCell.append(save);
      }

      row.append(agentCell, rankCell, renderFlags(person.flags ?? []), actionCell);
      return row;
    }));
  }

  async function load() {
    setStatus("Loading personnel…");
    const { data, error } = await getSupabaseClient().rpc("access_roster");
    if (error) throw error;
    roster = Array.isArray(data) ? data : [];
    renderLegend();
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
    notesDialog.open({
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
      const { data, error } = await client.rpc("set_rank", { p_target_user_id: person.user_id, p_rank: newRank });
      if (error) throw error;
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
