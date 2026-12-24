const ALWAYS = ["home_pending", "my_access", "datafort_log", "config_rows", "access_history", "armory_log", "record_history", "personnel_file", "paper_read", "warren_record", "warren_linkable"];
const ARMORY = ["armory_models", "armory_items", "armory_parts", "armory_orders", "armory_requests", "armory_purchases", "armory_assignees", "armory_daemons", "armory_tuning"];
const TRACES = ["watchtower_targets", "watchtower_cases", "bridewell", "commission_affairs", "depot_evidence_records", "terminal_images"];
const LEDGER = ["command_budget_ledger", "command_budget_purchase_requests", "budget_funds", "armory_purchases", "watchtower_cases"];

const CHANGES = {
  armory_: ARMORY,
  codex_: ["my_codex", "watchtower_breaches", ...ARMORY],
  depot_evidence_: ["depot_evidence_records", "terminal_images"],
  bridewell_mission_: ["bridewell"],
  bridewell_arrest_remove: ["bridewell"],
  bridewell_: TRACES,
  commission_agreement_: ["paperwork", ...TRACES],
  commission_memo_: ["commission_ncpd", "watchtower_cases"],
  commission_shift_: ["commission_ncpd"],
  internal_case_: ["internal_cases", "paperwork", "terminal_images"],
  watchtower_case_link: ["watchtower_cases"],
  watchtower_case_: ["commission_ncpd", "command_register", "paperwork", "watchtower_breaches", ...TRACES],
  watchtower_group_: ["watchtower_groups", "watchtower_cases", "commission_affairs"],
  watchtower_breach_: ["watchtower_breaches"],
  watchtower_add_note: [...TRACES, ...LEDGER],
  watchtower_record_traces: [...TRACES, ...LEDGER],
  watchtower_update_runner: TRACES,
  image_: ["terminal_images"],
  paper_: ["paperwork", "internal_cases"],
  personnel_: ["watchtower_targets", "terminal_images"],
  command_budget_ledger: LEDGER,
  submit_command_purchase_request: LEDGER,
  review_command_purchase_request: LEDGER,
  withdraw_command_purchase_request: LEDGER,
  warren_member: null,
  warren_: ["warren", "terminal_images"],
  discord_: [],
  maintenance_: []
};

export function affects(write, read) {
  const [, reads] = Object.entries(CHANGES).find(([start]) => write.startsWith(start)) ?? [];
  return !reads || ALWAYS.includes(read) || reads.includes(read);
}
