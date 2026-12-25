import { reloadIfRefused } from "../../db.js";
import { getWorldDateTimeLabel } from "../../rules/dates.js";

export function emergencySacBlock(access, { rpc, refreshAccess, dialog }) {
  if (!access.canAssumeActingSac && !access.actingSac?.emergency) return null;
  const acting = access.actingSac;
  if (acting && !acting.emergency) return null;
  const end = Boolean(acting);
  const note = end
    ? `${acting.ends_at ? `Acting SAC authority ends ${getWorldDateTimeLabel(acting.ends_at)} unless relinquished earlier.` : "Acting SAC authority remains in effect until relinquished or revoked."} Your own rank and post are unchanged. Open decisions shall be handed over in writing within 24 hours (SOP B.6.3).`
    : access.text("command.personnel.emergency");
  const ahead = end ? [] : access.officersAhead;
  return {
    type: "form", heading: "Emergency command authority", tone: "warning", note,
    submitLabel: end ? "Relinquish Acting SAC" : "Assume Acting Special Agent in Charge",
    fields: [{ name: "reason", label: end ? "Handover reason" : "Emergency reason", type: "textarea", rows: 3, maxLength: 1000, required: true }, ...(ahead.length ? [{ name: "passed", label: `Why each officer above you cannot serve: ${ahead.join("; ")}`, type: "textarea", rows: 3, maxLength: 1000, required: true }] : [])],
    onSubmit: async ({ reason, passed }) => {
      await rpc(end ? "relinquish_emergency_sac" : "assume_emergency_sac", { p_reason: reason, ...(passed && { p_passed: passed }) }).catch(reloadIfRefused(refreshAccess));
      dialog.close();
      await refreshAccess();
    }
  };
}
