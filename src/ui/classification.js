export function combinedMark(access, ...keys) {
  const marks = [...new Set(keys.filter(Boolean))].map((key) => access.classification(key));
  if (marks.some((spec) => !spec)) throw new Error("Refresh to load the current classifications.");
  marks.sort((a, b) => b.level - a.level);
  return marks.length ? { ...marks[0], marking: marks.map((spec) => spec.marking).join(" · "), audience: marks.map((spec) => spec.audience).join(" · ") } : null;
}

const RECLASSIFY_NOTE = "The record stays as it is. The Datafort keeps the old and new classification, who changed it, and why. Only classifications you are cleared for are offered.";

function classificationOptions(access, type, keep) {
  const offered = access.classifications.filter((entry) => entry.key === keep || (entry.cleared && !entry.retired && entry.applies_to.includes(type)));
  return [...(access.classified[type]?.optional ? [{ value: "", label: "Unclassified — everyone with access" }] : []), ...offered.map((entry) => ({ value: entry.key, label: `${entry.marking} — ${entry.audience}` }))];
}

export const classificationField = (access, type, value = access.classified[type]?.default) => ({ name: "classification", label: "Classification", type: "select", value: value ?? "", options: classificationOptions(access, type, value), wide: true });

export const reclassifyTab = (dialog, access, type, record, write) => ({ id: "reclassify", label: "Reclassify", block: dialog.form(reclassifyForm(access, type, record, (args) => write("reclassify", args))) });

export const reclassifyForm = (access, type, record, save) => ({
  submitLabel: "Reclassify",
  note: RECLASSIFY_NOTE,
  fields: [classificationField(access, type, record.classification), { name: "reason", label: "Reason", maxLength: 300, required: true, wide: true }],
  run: ({ classification, reason }) => save({ p_record: type, p_id: record.id, p_classification: classification, p_reason: reason })
});
