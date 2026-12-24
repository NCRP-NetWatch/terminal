import { actionBar, button, compose, element, part, statusLine, submitButton, toned, writeTo } from "../../ui/dom.js";
import { notesList } from "../../ui/dialog.js";
import { createEntryTable, setOptions } from "../../ui/fields.js";
import { imageDrop } from "../../ui/images.js";
import { rail } from "../../ui/rails.js";
import { NONE, foldText, plural, textMatcher } from "../../rules/format.js";
import { ACCESS_POINT, DEEP_DIVE, MAX_TRACE_BATCH, TARGET_FIELDS, VALUE_FIELDS, noteField, traceBody, traceMeta } from "../../rules/watchtower.js";
import { codexOptions } from "../../rules/codex.js";
import { underInvestigation } from "../../rules/cases.js";

const DETAIL_FIELDS = ["affiliation", "status"];
const RECENT = 12;

function buildColumns(options) {
  return [
    { name: "method", label: "Trace type", type: "select", options: options.method },
    { ...TARGET_FIELDS.name, label: "Target" },
    TARGET_FIELDS.affiliation,
    { ...TARGET_FIELDS.status, options: options.status },
    { name: "relay", label: "Relay flagged at", type: "select", options: options.relay },
    { label: "Sanction", fields: [{ name: "sanction", label: "Sanction", type: "select", options: options.sanction }, ...VALUE_FIELDS.map((name) => ({ name, label: name, type: "number", inputMode: "numeric", step: 1, hidden: true }))] },
    noteField("Notes / Reason", { name: "note", rows: 1 })
  ];
}

function describeResults(results) {
  const sanctions = results.filter((result) => result.sanction).length;
  const created = results.filter((result) => result.created).length;
  const lines = [
    `${plural(results.length, "trace")}${sanctions ? ` and ${plural(sanctions, "sanction")}` : ""} recorded${created ? ` · ${plural(created, "new target")} filed` : ""}.`
  ];
  for (const result of results) {
    if (result.statusResult === "kept") lines.push(`Trace ${result.row} (${result.name}): status stays ${result.status}; WATCHTOWER can lower it from the target file.`);
    if (result.statusResult === "agreement") lines.push(`Trace ${result.row} (${result.name}): status is ${result.status}. ${result.requestedStatus} is for colleagues with NetWatch as their affiliation; WATCHTOWER sets it for a runner under a protective agreement.`);
    if (result.affiliationResult === "kept") lines.push(`Trace ${result.row} (${result.name}): affiliation stays ${result.affiliation}; WATCHTOWER can change it from the target file.`);
  }
  return lines;
}

export function createTraceRecorder({ rootEl, intro, submitLabel, text, images, findRecord, recentTraces, linkOf, getStatuses, getCodes, getCharges, getCodex, canLookup, canReview, renderStatusKey, renderChargeKey, followUp = () => ({ lines: [], actions: [] }), onSubmitTraceBatch }) {
  const methodOf = (values) => values.method || ACCESS_POINT;
  const sanctionsFor = (method) => [NONE, ...getCharges().options(method)];
  const options = {
    method: () => getCodes().list("method"),
    status: () => [{ value: "", label: "—" }, ...getStatuses().options()],
    sanction: () => sanctionsFor(ACCESS_POINT),
    relay: () => codexOptions(getCodex(), "relay")
  };
  const columns = buildColumns(options);
  const deckEl = element("div", "trace-deck");
  const countEl = element("span", "data-label");
  const addButton = button("Add trace");
  const submitBatchBtn = submitButton(submitLabel);
  const messageEl = statusLine();
  const nextEl = element("div");
  const keyEl = element("dl", "key-list");
  const chargeEl = element("dl", "key-list");
  const searchEl = Object.assign(element("input", "field-search"), { type: "search", autocomplete: "off", placeholder: "Search target, route, or notes…" });
  searchEl.setAttribute("aria-label", "Search recent traces");
  const recentEl = element("div", "trace-recent");
  const recentPanel = rail({ key: "recent-traces", label: "recent traces" }, "panel", element("h3", "block-heading", "RECENT TRACES"), searchEl, recentEl);
  const formEl = compose("form", "trace-recorder", deckEl, compose("div", "form-actions trace-recorder-bar", countEl, compose("div", "button-row", button("Clear", () => { table.reset(); say(""); nextEl.replaceChildren(); }), addButton, submitBatchBtn)), messageEl, nextEl);
  const say = writeTo(messageEl);
  countEl.setAttribute("aria-live", "polite");
  rootEl.append(compose("div", "split-layout trace-layout", rail({ key: "status-key", label: "status key" }, "panel stack", element("h3", "block-heading", "STATUS KEY"), keyEl, element("h3", "block-heading", "CHARGE KEY"), chargeEl), recentPanel, formEl));

  function describeTarget(name, chosenStatus) {
    if (!name || !canLookup()) return { text: "" };
    const statuses = getStatuses();
    const record = findRecord(name);
    if (!record) {
      const status = statuses.get(chosenStatus || statuses.defaultCode);
      return { text: `New target · filed as ${status?.code ?? "default status"}`, tone: status?.tone };
    }
    const status = statuses.get(record.status);
    return {
      text: [
        record.wanted && `MOST WANTED · ${getCodes().label("wanted_priority", record.wanted) ?? record.wanted}`,
        record.status,
        record.role && `${record.roleLabel}, ${record.affiliation}`,
        plural(record.traces, "prior trace"),
        ...underInvestigation(record.openCases),
        status?.notice
      ].filter(Boolean).join(" · "),
      tone: record.wanted ? "danger" : status?.tone
    };
  }

  function refreshRows(rows) {
    const firstRows = new Map();
    rows.forEach(({ el, inputs, values, contextEl }, index) => {
      const method = methodOf(values);
      const deep = method === DEEP_DIVE;
      if (el.dataset.method !== method) {
        el.dataset.method = method;
        setOptions(inputs.sanction, sanctionsFor(method));
        const relayBox = inputs.relay.closest(".field");
        relayBox.hidden = !deep;
        inputs.relay.disabled = !deep;
      }
      const charge = getCharges().get(inputs.sanction.value);
      for (const name of VALUE_FIELDS) {
        const chosen = charge?.value_key === name;
        Object.assign(inputs[name], { hidden: !chosen, disabled: !chosen, required: chosen });
        if (chosen) Object.assign(inputs[name], { min: charge.value_min, max: charge.value_max, placeholder: charge.field.placeholder, title: charge.field.label });
        if (chosen) inputs[name].setAttribute("aria-label", `Trace ${index + 1} ${charge.field.label}`);
      }
      inputs.relay.required = deep && Boolean(values.name);
      const key = foldText(values.name);
      const repeat = key && firstRows.has(key) ? `Same target as trace ${firstRows.get(key)}` : "";
      if (key && !firstRows.has(key)) firstRows.set(key, index + 1);
      const context = describeTarget(values.name, values.status);
      contextEl.textContent = [repeat, context.text].filter(Boolean).join(" · ");
      toned(el, context.tone);
    });
  }

  function attachAutofill(row) {
    let autoFilled = {};
    const fill = () => {
      const target = findRecord(row.inputs.name.value);
      const next = {};
      for (const field of DETAIL_FIELDS) {
        const input = row.inputs[field];
        const wasAutoFilled = input.value === autoFilled[field];
        if (target && (!input.value.trim() || wasAutoFilled)) {
          input.value = target[field] ?? "";
          next[field] = input.value;
        } else if (!target && wasAutoFilled) {
          input.value = "";
        }
      }
      autoFilled = next;
    };
    row.inputs.name.addEventListener("input", fill);
    row.inputs.name.addEventListener("change", fill);
  }

  function attachImages(row) {
    row.files = Object.assign(element("input"), { type: "file", multiple: true, name: "" });
    row.files.setAttribute("aria-label", "Trace images");
    row.el.append(compose("div", "field field-wide", element("span", "", "Images"), imageDrop(row.files)));
  }

  const table = createEntryTable({
    bodyEl: deckEl,
    columns,
    addButton,
    countEl,
    maxRows: MAX_TRACE_BATCH,
    card: "TRACE",
    defaults: ({ method = ACCESS_POINT }) => ({ method }),
    onRowCreate(row) {
      row.contextEl = element("small", "data-label entry-card-context");
      row.contextEl.setAttribute("aria-live", "polite");
      row.numberEl.after(row.contextEl);
      attachAutofill(row);
      attachImages(row);
      say("");
    },
    onChange: refreshRows
  });

  function collectEntries() {
    const rows = table.rows();
    const entries = [];
    for (const [index, { inputs, values, files }] of rows.entries()) {
      const row = index + 1;
      const deep = methodOf(values) === DEEP_DIVE;
      if (!values.name && (values.affiliation || values.status || values.note || values.sanction || (deep && values.relay) || files.files.length)) {
        inputs.name.focus();
        return { error: `Trace ${row}: add a target to every trace that has other information, or remove that trace.` };
      }
      if (!values.name) continue;
      const problem = getCharges().validate({ ...values, reason: values.note });
      if (problem) {
        inputs[problem.field === "reason" ? "note" : problem.field].focus();
        return { error: `Trace ${row} (${values.name}): ${problem.message}` };
      }
      entries.push({ entry: { row, ...values, method: deep ? DEEP_DIVE : null, sanction: values.sanction || null, ...getCharges().read(values), relay: deep && values.relay || null }, files: [...files.files] });
    }
    if (!entries.length) {
      rows[0]?.inputs.name.focus();
      return { error: "Enter at least one target before submitting." };
    }
    return { entries };
  }

  async function attachFiles(entries, results) {
    const failed = [];
    for (const { entry, files } of entries) {
      const targetId = results.find((result) => result.row === entry.row)?.targetId;
      for (const file of files) await images.upload({ kind: "target", id: targetId, file }).catch((error) => failed.push(`${entry.name}: ${error.message}`));
    }
    if (entries.some(({ files }) => files.length)) await images.load().catch(console.error);
    return failed.map((line) => `Image not attached for ${line}`);
  }

  function renderRecent() {
    recentPanel.hidden = !canReview();
    if (recentPanel.hidden) return;
    const matches = textMatcher(searchEl.value);
    const shown = recentTraces()
      .filter(({ note, record }) => matches([record.name, record.affiliation, note.route, note.text]))
      .sort((a, b) => Date.parse(b.note.addedAt) - Date.parse(a.note.addedAt))
      .slice(0, RECENT);
    recentEl.replaceChildren(notesList(shown.map(({ note, record }) => ({ ...note, title: record.name, ...linkOf(record), text: traceBody(note), meta: traceMeta(note), tone: getStatuses().toneOf(record.status) })), "No traces recorded."));
  }

  searchEl.addEventListener("input", renderRecent);
  window.addEventListener("beforeunload", (event) => { if (table.rows().some(({ values }) => values.name || values.note)) event.preventDefault(); });

  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { entries, error } = collectEntries();
    if (error) return say(error);
    table.setDisabled(true);
    submitBatchBtn.disabled = true;
    say("Submitting traces…");
    nextEl.replaceChildren();
    try {
      const { results, notice } = await onSubmitTraceBatch(entries.map(({ entry }) => entry));
      table.reset();
      const next = followUp(results);
      const lines = [...describeResults(results), ...next.lines];
      nextEl.replaceChildren(...actionBar(next.actions));
      say([...lines, entries.some(({ files }) => files.length) && "Uploading images…", notice].filter(Boolean).join("\n"));
      const failed = await attachFiles(entries, results);
      say([...lines, ...failed, notice].filter(Boolean).join("\n"));
    } catch (submitError) {
      console.error(submitError);
      say(`Could not submit the traces. ${submitError.message ?? "Check your connection and try again."}`);
    } finally {
      submitBatchBtn.disabled = false;
      table.setDisabled(false);
    }
  });

  return {
    ensureRows: table.ensureRows,
    start(name) {
      const blank = () => table.rows().find(({ values }) => !values.name && !values.note);
      table.ensureRows();
      if (!blank()) addButton.click();
      const row = blank();
      if (!row) return;
      row.inputs.name.value = name;
      row.inputs.name.dispatchEvent(new Event("input", { bubbles: true }));
      row.inputs.note.focus();
    },
    clear() {
      table.clear();
      searchEl.value = "";
      nextEl.replaceChildren();
      say("");
    },
    refresh() {
      part(rootEl, "intro").textContent = text(intro, { status: getStatuses().defaultCode || "the default status" });
      renderStatusKey(keyEl);
      renderChargeKey(chargeEl);
      const lists = Object.entries(options).map(([name, list]) => [name, list()]);
      for (const { el, inputs } of table.rows()) {
        for (const [name, list] of lists) if (name !== "sanction") setOptions(inputs[name], list);
        delete el.dataset.method;
      }
      refreshRows(table.rows());
      renderRecent();
    }
  };
}
