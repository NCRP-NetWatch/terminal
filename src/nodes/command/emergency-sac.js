import { getWorldDateTimeLabel } from "../../rules/dates.js";

export function emergencySacBlock(access, { rpc, refreshAccess, dialog }) {
  if (!access.canAssumeActingSac && !access.actingSac?.emergency) return null;
  const acting = access.actingSac;
  if (acting && !acting.emergency) return null;
  const end = Boolean(acting);
  const note = end
    ? `${acting.ends_at ? `Acting SAC authority ends ${getWorldDateTimeLabel(acting.ends_at)} unless relinquished earlier.` : "Acting SAC authority remains in effect until relinquished or revoked."} Your permanent rank and post will remain unchanged.`
    : "Emergency use only. Full SAC authority remains in effect until relinquished or revoked, even if the SAC is active. Your reason, appointment and time will be recorded in COMMAND.";
  return {
    type: "form", heading: "Emergency command authority", tone: "warning", note,
    submitLabel: end ? "Relinquish Acting SAC" : "Assume Acting Special Agent in Charge",
    fields: [{ name: "reason", label: end ? "Handover reason" : "Emergency reason", type: "textarea", rows: 3, maxLength: 1000, required: true }],
    onSubmit: async ({ reason }) => {
      await rpc(end ? "relinquish_emergency_sac" : "assume_emergency_sac", { p_reason: reason });
      dialog.close();
      await refreshAccess();
    }
  };
}
