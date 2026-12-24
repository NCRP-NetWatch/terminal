import { blockHeading } from "./dom.js";
import { createComposer } from "./composer.js";
import { notesList } from "./dialog.js";
import { titleCase } from "../rules/format.js";

const TONES = { PENDING: "warning", APPROVED: "case", REJECTED: "danger", WITHDRAWN: "neutral" };
const NOTE_LENGTH = 500;

export const isPending = ({ status }) => status === "PENDING";
export const requestStatus = ({ status }) => ({ label: titleCase(status), tone: TONES[status] });

export function createDecisions() {
  const composer = createComposer();

  function draw(request, { placeholder, reviewer, decides, approve, reject }) {
    if (!isPending(request)) return [blockHeading("DECISION"), notesList([{ title: requestStatus(request).label, tone: TONES[request.status], author: reviewer, addedAt: request.reviewed_at, text: request.review_note ?? "" }])];
    return decides ? [blockHeading("DECISION"), composer.draw({
      key: request.id, maxLength: NOTE_LENGTH, placeholder, missing: "A rejection must state its reason.",
      actions: [["Approve", approve, true], ["Reject", reject]]
    })] : [];
  }

  return { draw, reset: composer.reset };
}
