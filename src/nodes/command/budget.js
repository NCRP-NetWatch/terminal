import { RELOAD_FAILED, readHistory, reloadIfRefused, reloaded, rowsIf, unwrap, writer } from "../../db.js";
import { ENTRY_TONES, FUND_TONES, aggregateBudgetRows, getEntryLabel, getOpenCommitments, nodeOptions, ofFund, validateLedgerBatch } from "../../rules/budget.js";
import { getWorldDateLabel, getWorldDateTimeLabel, getWorldFiscalYear } from "../../rules/dates.js";
import { agentLabel, choices, compareText, formatCents, formatCount, formatList, noneShown, normalizeCode, personLabel, plural, textMatcher } from "../../rules/format.js";
import { createCodeBook } from "../../rules/watchtower.js";
import { actionBar, actionCell, blockHeading, cell, codedPick, compose, countStrip, dataTable, element, fillDatalist, kickerOf, linkButton, listOr, part, recordHead, tag, writeTo } from "../../ui/dom.js";
import { setOptions } from "../../ui/fields.js";
import { documentSheet, passage } from "../../ui/markdown.js";
import { createPicker, keepRecord } from "../../ui/navigation.js";
import { createDecisions, isPending, requestStatus } from "../../ui/requests.js";

const LOADING = "Loading the budget…";
const PURCHASES = choices([["ENCUMBRANCE", "Hold funds"], ["PURCHASE", "Record paid purchase"]]);
const purchaseLabel = (type) => PURCHASES.find(({ value }) => value === type)?.label ?? type;
const AMOUNT_FIELD = { name: "amount", label: "Amount (€$)", type: "number", min: 0.01, step: 0.01, required: true };
const REASON_FIELD = { name: "reason", label: "Reason", maxLength: 500, required: true, wide: true };
const createPurchaseId = (prefix) => `${prefix}-${getWorldFiscalYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
const GROUPS = [
  { value: "pending", label: "Awaiting a decision", rows: ({ requests }) => requests.filter(isPending) },
  { value: "funds", label: "Funds", rows: ({ funds }) => funds },
  { value: "decided", label: "Decided requests", rows: ({ requests }) => requests.filter((request) => !isPending(request)) }
];
const VIEWS = [{ value: "", label: "All" }, ...GROUPS];
const EMPTY = { ledger: [], funds: [], requests: [], directory: [], names: new Map(), records: new Map(), codes: createCodeBook(), totals: aggregateBudgetRows([]) };

export function createBudget({ rootEl, dialog, table, readRows, rpc, getAccess, can, sees, openRecord, personnel, activeNodeNames, onLoad }) {
  const searchEl = part(rootEl, "search");
  const viewEl = part(rootEl, "view");
  const fileEl = part(rootEl, "add");
  const openEl = part(rootEl, "open-fund");
  const listEl = part(rootEl, "list");
  const detailEl = part(rootEl, "detail");
  const say = writeTo(part(rootEl, "status"));
  const openForm = dialog.formIn(kickerOf(rootEl));
  const decisions = createDecisions();
  const codeOf = (row) => row.purchase_id ?? row.fund_code;
  const picker = createPicker({ keyOf: codeOf, nameOf: codeOf, onPick: show });
  let data = EMPTY;
  let notice = LOADING;
  let loadId = 0;
  let picked;

  const posts = () => can("budget.manage");
  const files = () => can("budget.request") || posts();
  const nameOf = (id) => data.names.get(id) || (id === getAccess().userId ? getAccess().agentName : undefined);
  const choosable = () => can("budget.view") ? data.funds.filter((fund) => fund.actuals !== undefined) : data.directory;
  const fundOf = (code) => choosable().find((fund) => fund.fund_code === code);
  const write = writer(rpc, load);

  async function load() {
    const id = ++loadId;
    const views = can("budget.view");
    const [ledger, directory, requests, profiles, codes, purchases] = await Promise.all([
      rowsIf(views, () => readHistory(table("command_budget_ledger"), "id, created_at, fiscal_year, fund_code, division, object_code, ref_id, entry_type, amount, memo, recorded_by", "created_at", true)),
      rowsIf(!views && can("budget.request"), () => rpc("budget_funds")),
      rowsIf(can("budget.request") || sees("budget.manage"), () => readHistory(table("command_budget_purchase_requests"), "id, purchase_id, fund_code, division, object_code, entry_type, amount, memo, requested_by, status, submitted_at, review_note, reviewed_by, reviewed_at", "submitted_at", false)),
      rowsIf(views, () => readRows("profiles", "user_id, agent_name")),
      readRows("terminal_codes", "category, code, label, tone, sort_order, retired_at"),
      rowsIf(views && can("armory.view"), () => rpc("armory_purchases"))
    ]);
    if (id !== loadId) return;
    const totals = aggregateBudgetRows(ledger);
    data = {
      ledger, directory, requests, totals, funds: totals.rows, codes: createCodeBook(codes),
      names: new Map(profiles.map((profile) => [profile.user_id, profile.agent_name?.trim()])),
      records: new Map(purchases.map((purchase) => [purchase.purchase_id, purchase.records]))
    };
    notice = "";
    onLoad();
  }

  async function post(entries, done) {
    const { valid, errors, entries: batch } = validateLedgerBatch(entries.map((entry) => ({ fiscal_year: getWorldFiscalYear(), ...entry })), data.ledger, activeNodeNames);
    if (!valid) throw new Error(errors.join(" "));
    await unwrap(table("command_budget_ledger").insert(batch.map((entry) => ({ ...entry, recorded_by: getAccess().userId })))).catch(reloadIfRefused(load));
    rpc.changed("command_budget_ledger");
    if (!await reloaded(load)) return RELOAD_FAILED;
    say(done);
  }

  function purchaseFields(fund, amount = AMOUNT_FIELD) {
    return [
      { name: "division", label: "NODE", type: "select", required: true, value: activeNodeNames.includes(fund?.node) ? fund.node : "", options: nodeOptions(activeNodeNames) },
      { name: "object", label: "OBJCODE", maxLength: 80, list: "budgetObjectSuggestions", required: true },
      amount,
      REASON_FIELD
    ];
  }

  function openPurchase() {
    const funds = choosable();
    let chosen = fundOf(picked?.fund_code) ?? (funds.length === 1 ? funds[0] : undefined);
    openForm("File purchase", {
      submitLabel: posts() ? "Post purchase" : "Submit for approval",
      again: ["amount", "reason"],
      note: `Hold funds for a purchase still to be made. Record a paid purchase once the fund has paid it.${posts() ? " To pay an open hold, use the hold in its fund." : " COMMAND decides the request."}`,
      fields: [
        { name: "type", label: "Action", type: "select", options: PURCHASES },
        { name: "fund", label: "Fund", type: "select", required: true, wide: true, value: chosen?.fund_code ?? "", options: [{ value: "", label: "Choose fund" }, ...funds.map((fund) => ({ value: fund.fund_code, label: [fund.fund_code, fund.available === undefined ? fund.node || "NODE unassigned" : `${formatCents(fund.available)} available`].join(" · ") }))] },
        ...purchaseFields(chosen)
      ],
      onChange({ fund }, form) {
        if (fund === (chosen?.fund_code ?? "")) return;
        chosen = fundOf(fund);
        form.elements.division.value = activeNodeNames.includes(chosen?.node) ? chosen.node : "";
      },
      async run({ type, fund: code, division, object, amount, reason }) {
        const available = fundOf(code)?.available;
        if (posts() && Number(amount) > available) throw new Error(`The amount exceeds the ${formatCents(available)} available in this fund.`);
        const purchaseId = createPurchaseId("P");
        const failed = await write("submit_command_purchase_request", {
          p_purchase_id: purchaseId, p_fiscal_year: getWorldFiscalYear(), p_fund_code: code, p_division: division,
          p_object_code: object, p_entry_type: type, p_amount: Number(amount), p_memo: reason
        }, ([{ final_status: status }]) => {
          picker.select(status === "APPROVED" && can("budget.view") ? code : purchaseId);
          say(status === "APPROVED" ? `Purchase ${purchaseId} posted.` : `Budget request ${purchaseId} submitted. COMMAND decides it.`);
        });
        return failed;
      }
    });
  }

  const openFund = () => openForm("Open fund", {
    submitLabel: "Open fund",
    note: "Open a fund under a NODE with its first cash balance. A fund is opened once and cannot be reopened.",
    fields: [
      { name: "fund", label: "Fund", maxLength: 40, required: true },
      { name: "division", label: "NODE", type: "select", required: true, options: nodeOptions(activeNodeNames) },
      { ...AMOUNT_FIELD, min: 0 },
      REASON_FIELD
    ],
    run({ fund, division, amount, reason }) {
      const code = normalizeCode(fund);
      picker.select(code);
      return post([{ fund_code: code, division, entry_type: "APPROPRIATION", amount, memo: reason }], `Fund ${code} opened.`);
    }
  });

  const balanceNote = (fund) => `Cash Balance ${formatCents(fund.actuals)} · Held Funds ${formatCents(fund.encumbered)} · Available Funds ${formatCents(fund.available)}`;

  const openDeposit = (fund) => openForm(fund.fund_code, {
    submitLabel: "Add money",
    note: balanceNote(fund),
    fields: [{ name: "deposits", label: "Deposits", type: "rows", addLabel: "Add deposit", required: true, columns: [AMOUNT_FIELD, REASON_FIELD] }],
    run: ({ deposits }) => post(deposits.map(({ amount, reason }) => ({ fund_code: fund.fund_code, division: fund.node, entry_type: "DEPOSIT", amount, memo: reason })), `${plural(deposits.length, "deposit")} added to ${fund.fund_code}.`)
  });

  const openWithdrawal = (fund) => openForm(fund.fund_code, {
    submitLabel: "Withdraw money",
    note: balanceNote(fund),
    fields: purchaseFields(fund, { ...AMOUNT_FIELD, max: fund.available }),
    run({ division, object, amount, reason }) {
      const id = createPurchaseId("R");
      return post([{ fund_code: fund.fund_code, division, object_code: object, ref_id: id, entry_type: "CREDIT", amount, memo: reason }], `Withdrawal ${id} recorded.`);
    }
  });

  const openBalance = (fund) => openForm(fund.fund_code, {
    submitLabel: "Set cash balance",
    note: `${balanceNote(fund)}. Enter the corrected cash balance, before held funds are deducted.`,
    fields: [{ ...AMOUNT_FIELD, label: "Cash balance (€$)", min: 0 }, REASON_FIELD],
    run: ({ amount, reason }) => post([{ fund_code: fund.fund_code, division: fund.node, entry_type: "ACTUAL", amount, memo: reason }], `Cash balance of ${fund.fund_code} set.`)
  });

  const settleHold = (hold, label, type, note, done, reason) => openForm(hold.ref_id, {
    submitLabel: label,
    note,
    fields: [{ ...AMOUNT_FIELD, max: hold.open_amount, value: hold.open_amount }, { ...REASON_FIELD, value: reason }],
    run({ amount, reason: memo }) {
      const { fund_code, division, object_code, ref_id } = hold;
      if (type === "PURCHASE" && Number(amount) > fundOf(fund_code).actuals) throw new Error("The amount exceeds the cash balance of the fund.");
      return post([{ fund_code, division, object_code, ref_id, entry_type: type, amount, memo }], `${done} for ${ref_id}.`);
    }
  });
  const openPay = (hold) => settleHold(hold, "Pay held funds", "PURCHASE", `${formatCents(hold.open_amount)} is held. A payment below that amount leaves the rest on hold.`, "Payment recorded", hold.memo);
  const openCancel = (hold) => settleHold(hold, "Cancel held funds", "LIQUIDATION", `${formatCents(hold.open_amount)} is held. The amount cancelled returns to Available Funds, and no purchase is recorded.`, "Hold released");

  const purchaseCell = (row, reference) => cell(compose("div", "ledger-name", element("strong", "", reference), element("small", "", [row.division, row.object_code].filter(Boolean).join(" / "))));
  const amountCell = (amount) => cell(formatCents(amount), "ledger-end ledger-fit");

  function holdsTable(fund) {
    const holds = getOpenCommitments(ofFund(data.ledger, fund.fund_code));
    return [
      blockHeading(`OPEN HOLDS (${formatCount(holds.length)})`),
      listOr(holds, () => dataTable(["Purchase ID", "Reason", "Held", ...(posts() ? ["Action"] : [])], holds.map((hold) => compose("tr", "", purchaseCell(hold, hold.ref_id), cell(hold.memo ?? ""), amountCell(hold.open_amount), posts() && actionCell(hold, [["Pay", openPay], ["Cancel", openCancel]]))), { name: `Open holds of ${fund.fund_code}`, className: "ledger" }), "No funds on hold.")
    ];
  }

  function ledgerRow(row) {
    const records = data.records.get(row.ref_id) ?? [];
    return compose("tr", "",
      cell(compose("div", "ledger-name", element("strong", "", getWorldDateLabel(row.created_at)), element("small", "", row.recorded_by ? personnel.link(row.recorded_by, nameOf(row.recorded_by), agentLabel(nameOf(row.recorded_by))) : "System")), "ledger-fit"),
      cell(tag({ label: getEntryLabel(row), tone: ENTRY_TONES[row.entry_type] }), "ledger-fit"),
      cell(compose("div", "ledger-name", element("span", "", row.memo || "No reason recorded."), element("small", "", [`FY ${row.fiscal_year}`, row.ref_id, row.ref_id && row.division, row.object_code, records.length && `Paid for ${formatList(records)}`].filter(Boolean).join(" · ")))),
      amountCell(row.amount));
  }

  function showFund(fund) {
    const entries = ofFund(data.ledger, fund.fund_code).toReversed();
    const opened = fund.actuals !== undefined;
    return [
      recordHead({ icon: "budget-ledger", kicker: "COMMAND // FUND", title: fund.fund_code, code: opened && formatCents(fund.available), meta: opened && "Available Funds", mark: { label: fund.status, tone: FUND_TONES[fund.status] } }),
      ...actionBar(posts() && opened ? [["Add money", () => openDeposit(fund)], ["Withdraw money", () => openWithdrawal(fund)], ["Set cash balance", () => openBalance(fund)]] : []),
      documentSheet({
        key: "budget-fund",
        label: "FUND",
        facts: [
          { term: "NODE", description: fund.node || "—" },
          { term: "Cash Balance", description: opened ? formatCents(fund.actuals) : "—" },
          { term: "Held Funds", description: formatCents(fund.encumbered) }
        ],
        main: [
          ...holdsTable(fund),
          blockHeading(`LEDGER (${formatCount(entries.length)})`),
          dataTable(["Recorded", "Entry", "Reason", "Amount"], entries.map(ledgerRow), { name: `Ledger of ${fund.fund_code}`, className: "ledger", emptyText: "No ledger entries recorded." })
        ]
      })
    ];
  }

  const review = (request, decision, done) => (note, clear) => write("review_command_purchase_request", { p_request_id: request.id, p_decision: decision, p_note: note || null }, () => {
    clear();
    say(`Budget request ${request.purchase_id} ${done}.`);
  });

  const withdraw = (request) => write("withdraw_command_purchase_request", { p_request_id: request.id }, () => say(`Budget request ${request.purchase_id} withdrawn.`)).then((failed) => { if (failed) say(failed); }, (error) => say(`Could not withdraw the request. ${error.message}`));

  function showRequest(request) {
    const own = request.requested_by === getAccess().userId;
    const requester = personLabel(nameOf(request.requested_by));
    const fund = can("budget.view") && data.funds.find(({ fund_code: code }) => code === request.fund_code);
    return [
      recordHead({ icon: "budget-ledger", kicker: "COMMAND // BUDGET REQUEST", title: `${purchaseLabel(request.entry_type)} · ${formatCents(request.amount)}`, code: request.purchase_id, meta: `Submitted ${getWorldDateTimeLabel(request.submitted_at)}`, mark: requestStatus(request) }),
      ...actionBar(own && isPending(request) ? [["Withdraw", () => void withdraw(request)]] : []),
      documentSheet({
        key: "budget-request",
        label: "REQUEST",
        facts: [
          { term: "Requester", description: personnel.link(request.requested_by, nameOf(request.requested_by), requester) },
          { term: "Fund", description: fund ? linkButton(fund.fund_code, `Open fund ${fund.fund_code}`, () => openRecord(fund.fund_code, "command", "budget")) : request.fund_code },
          ...(fund ? [{ term: "Available Funds", description: fund.available === undefined ? "—" : formatCents(fund.available), tone: isPending(request) && Number(request.amount) > fund.available ? "danger" : undefined }] : []),
          { term: "NODE", description: request.division },
          { term: "OBJCODE", description: request.object_code }
        ],
        main: [
          ...passage("REASON", request.memo),
          ...decisions.draw(request, {
            placeholder: `Note to ${requester}. A rejection requires one.`,
            reviewer: request.reviewed_by !== request.requested_by && nameOf(request.reviewed_by),
            decides: posts() && !own,
            approve: review(request, "APPROVED", "approved and posted"),
            reject: review(request, "REJECTED", "rejected")
          })
        ]
      })
    ];
  }

  function show(row) {
    picked = row;
    detailEl.hidden = !row;
    detailEl.replaceChildren(...(row ? row.purchase_id ? showRequest(row) : showFund(row) : []));
  }

  const entry = (row) => row.purchase_id
    ? codedPick({ title: personLabel(nameOf(row.requested_by)), detail: [purchaseLabel(row.entry_type), row.fund_code].join(" · "), code: formatCents(row.amount), tone: requestStatus(row).tone })
    : codedPick({ title: row.fund_code, detail: row.node, code: row.available === undefined ? "NOT OPENED" : formatCents(row.available), tone: FUND_TONES[row.status] });

  function wordsOf(row) {
    if (row.purchase_id) return [row.purchase_id, row.fund_code, row.division, row.object_code, row.memo, nameOf(row.requested_by), purchaseLabel(row.entry_type), row.status];
    return [row.fund_code, row.node, ...ofFund(data.ledger, row.fund_code).flatMap((line) => [line.ref_id, line.object_code, line.memo])];
  }

  function render() {
    fileEl.hidden = !files();
    openEl.hidden = !posts();
    setOptions(viewEl, VIEWS.filter(({ value }) => value !== "funds" || can("budget.view")));
    const used = data.ledger.map((row) => row.object_code).filter(Boolean).sort(compareText);
    fillDatalist(part(rootEl, "object-suggestions"), [...new Set([...data.codes.list("object_code").map(({ value }) => value), ...used])]);
    const { totals } = data;
    countStrip(can("budget.view") ? [["Cash Balance", formatCents(totals.totalActuals)], ["Held Funds", formatCents(totals.totalEncumbered)], ["Available Funds", formatCents(totals.totalAvailable)]] : [], part(rootEl, "stats"));
    const matches = textMatcher(searchEl.value);
    picker.drawList(listEl, {
      groups: GROUPS.filter(({ value }) => !viewEl.value || value === viewEl.value).map(({ label, rows }) => ({ label, rows: rows(data).filter((row) => matches(wordsOf(row))) })).filter(({ rows }) => rows.length),
      entry,
      emptyText: noneShown(can("budget.view") ? "funds or requests" : "budget requests", data.funds.length + data.requests.length, notice)
    });
  }

  keepRecord(rootEl, picker, (key) => {
    searchEl.value = "";
    viewEl.value = "";
    picker.select(key);
  });

  for (const control of [searchEl, viewEl]) control.addEventListener("input", render);
  fileEl.addEventListener("click", openPurchase);
  openEl.addEventListener("click", openFund);

  return {
    load,
    render,
    funds: () => data.funds,
    getPending: () => notice || !(can("budget.request") || sees("budget.manage")) ? undefined : data.requests.filter(isPending).length,
    reset() {
      loadId += 1;
      data = EMPTY;
      notice = LOADING;
      searchEl.value = "";
      viewEl.value = "";
      picker.select(null);
      decisions.reset();
      say("");
      render();
    }
  };
}
