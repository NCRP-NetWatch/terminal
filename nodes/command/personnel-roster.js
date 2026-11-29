// NODE-0X-COMMAND personnel roster (SOP B.2.1 / B.2.2).
// Ranks can be changed within the actor's authority; flags are shown read-only and are
// edited directly in the database. Every rank or flag change is written to access_log.

const EMPTY_FLAG = "—";

export function createPersonnelRoster({ contentEl, notesDialog, getSupabaseClient, getAccess }) {
  const bodyEl = contentEl.querySelector("[data-roster-body]");
  const statusEl = contentEl.querySelector("[data-roster-status]");
  const legendEl = contentEl.querySelector("[data-flag-legend]");
  let roster = [];

  const setStatus = (message) => { statusEl.textContent = message; };
  const nameOf = (userId) => roster.find((person) => person.user_id === userId)?.agent_name;
  const flagLabels = () => new Map(getAccess().flagCatalog.map((item) => [item.flag, item]));

  function renderLegend() {
    legendEl.replaceChildren(...getAccess().flagCatalog.map((item) => {
      const wrapper = document.createElement("div");
      wrapper.className = "status-key-item";
      const term = document.createElement("dt");
      term.textContent = item.flag;
      const description = document.createElement("dd");
      description.textContent = item.description;
      wrapper.append(term, description);
      return wrapper;
    }));
  }

  function renderFlags(flags) {
    const cell = document.createElement("td");
    const known = flagLabels();
    if (!flags.length) {
      cell.textContent = EMPTY_FLAG;
      return cell;
    }
    for (const flag of flags) {
      const chip = document.createElement("span");
      chip.className = "access-flag";
      chip.textContent = flag;
      if (known.has(flag)) chip.title = known.get(flag).description;
      cell.append(chip);
    }
    return cell;
  }

  function renderRankCell(person) {
    const cell = document.createElement("td");
    const access = getAccess();
    if (!person.can_change_rank) {
      cell.textContent = person.rank || "Unassigned";
      return { cell };
    }

    const select = document.createElement("select");
    select.className = "db-sort";
    select.name = "rank";
    select.autocomplete = "off";
    select.setAttribute("aria-label", `Rank for ${person.agent_name || "unnamed agent"}`);
    if (!person.rank) {
      const unassigned = document.createElement("option");
      unassigned.value = "";
      unassigned.textContent = "Unassigned";
      unassigned.selected = true;
      select.append(unassigned);
    }
    for (const rank of access.assignableRanks) {
      const option = document.createElement("option");
      option.value = rank;
      option.textContent = rank;
      option.selected = rank === person.rank;
      select.append(option);
    }
    cell.append(select);
    return { cell, select };
  }

  function render() {
    bodyEl.replaceChildren(...roster.map((person) => {
      const row = document.createElement("tr");

      const agentCell = document.createElement("td");
      const nameButton = document.createElement("button");
      nameButton.type = "button";
      nameButton.className = "person-name";
      nameButton.textContent = person.agent_name || "Unnamed agent";
      nameButton.setAttribute("aria-label", `Access history for ${person.agent_name || "unnamed agent"}`);
      nameButton.addEventListener("click", () => void openHistory(person));
      agentCell.append(nameButton);

      const { cell: rankCell, select } = renderRankCell(person);
      const actionCell = document.createElement("td");
      if (select) {
        const save = document.createElement("button");
        save.type = "button";
        save.textContent = "Save rank";
        save.addEventListener("click", () => void saveRank(person, select, save));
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
      title: person.agent_name || "Unnamed agent",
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

  async function saveRank(person, select, button) {
    const newRank = select.value;
    if (!newRank || newRank === person.rank) {
      setStatus("No rank change to save.");
      return;
    }

    button.disabled = true;
    select.disabled = true;
    setStatus(`Saving rank for ${person.agent_name || "this agent"}…`);
    const client = getSupabaseClient();
    try {
      const { data, error } = await client.rpc("set_rank", {
        p_target_user_id: person.user_id,
        p_rank: newRank
      });
      if (error) throw error;
      await load();

      const { error: notifyError } = await client.functions.invoke("access-change-discord-notify", {
        body: { log_id: data?.log_id }
      });
      if (notifyError) {
        console.error("Rank updated, but the Discord notification failed", notifyError);
        setStatus("Rank updated, but the Discord notification could not be sent.");
      } else {
        setStatus("Rank updated and sent to Discord.");
      }
    } catch (error) {
      console.error(error);
      setStatus(`Could not update the rank. ${error.message ?? "Try again."}`);
      button.disabled = false;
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
    },
    getAgentName: nameOf
  };
}
