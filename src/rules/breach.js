export const PRIORITIES = ["Routine", "High", "High with group evidence"];

// Keep the assessment readable by older clients and preserve free-form legacy notes.
export function assessment(notes = "") {
  const match = /^Priority: (Routine|High|High with group evidence)\n(?:Notices: ([^\n]+)\n)?\n([\s\S]*)$/.exec(notes);
  return match ? { priority: match[1], notices: match[2] ?? "", details: match[3] } : { priority: "", notices: "", details: notes ?? "" };
}

export function breachNotes(priority, notices, details) {
  if (!PRIORITIES.includes(priority) || !details?.trim()) throw new Error("Record the priority, confirmation basis, action and outcome.");
  const attempts = notices?.trim().replace(/\s+/g, " ");
  if (priority !== "Routine" && !attempts) throw new Error("Record notification times, recipients and failed attempts.");
  const text = "Priority: " + priority + (attempts ? "\nNotices: " + attempts : "") + "\n\n" + details.trim();
  if (text.length > 1000) throw new Error("Keep priority, notices and notes within 1,000 characters combined.");
  return text;
}
