import { NODES } from "./access.js";
import { part, toned } from "./ui/dom.js";
import { setOptions } from "./ui/fields.js";
import { showField } from "./ui/forms.js";

const KEY = "netwatch:view";
const EDITING = "sac/";
const heldBy = (access) => access.staffEditing ? EDITING : access.view;
const titleOf = (id) => NODES.find((node) => node.id === id)?.title ?? "No assignment";
const assignmentOption = (id) => ({ value: id, label: titleOf(id) });
const nameOf = ({ label }, assignment) => [label, assignment && titleOf(assignment)].filter(Boolean).join(" · ");

function stored() {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch (error) {
    console.error(error);
    return "";
  }
}

export function createDtools({ buttonEl, editingEls, maintenanceEl, stripEl, dialog, maintenance, getAccess, refresh }) {
  let view = stored();

  function sync(access) {
    view = heldBy(access);
    const [rank, assignment] = access.view.split("/");
    buttonEl.hidden = !access.can("maintenance.control") && !access.views.length;
    for (const el of editingEls) toned(Object.assign(el, { hidden: access.staffEditing === null && !(access.view && access.can("oversight")), disabled: Boolean(access.view), ariaPressed: String(Boolean(access.staffEditing)) }), access.staffEditing && "warning");
    stripEl.hidden = !access.view;
    if (access.view) part(stripEl, "name").textContent = nameOf(access.views.find(({ key }) => key === rank), assignment);
    try {
      sessionStorage.setItem(KEY, view);
    } catch (error) {
      console.error("Could not keep the view", error);
    }
  }

  async function show(next) {
    const previous = view;
    view = next;
    await refresh();
    if (heldBy(getAccess()) === next) return;
    view = previous;
    await refresh();
    throw new Error("The view did not change. Try again.");
  }

  function viewForm({ views, view: current }) {
    const [rank, assignment] = current.split("/");
    const assignmentsOf = (key) => views.find((option) => option.key === key).assignments;
    return dialog.form({
      submitLabel: "Open view",
      note: "The Terminal opens with the access of this rank and assignment. Nothing can be saved until you end the view, and no one else is affected. Records that name you stay open to you.",
      fields: [
        { name: "rank", label: "Rank", type: "select", value: rank, options: views.map(({ key, label }) => ({ value: key, label })) },
        { name: "assignment", label: "Assignment", type: "select", value: assignment, options: ["", ...NODES.map(({ id }) => id)].map(assignmentOption) }
      ],
      onChange: (values, form) => {
        const assignments = assignmentsOf(values.rank);
        showField(form, "assignment", assignments.length > 0);
        setOptions(form.elements.assignment, assignments.map(assignmentOption));
      },
      run: (values) => show(`${values.rank}/${assignmentsOf(values.rank).length ? values.assignment : ""}`)
    });
  }

  function open(active) {
    const access = getAccess();
    const tabs = [
      access.can("maintenance.control") && { id: "maintenance", label: "Maintenance mode", block: maintenance.form() },
      access.views.length && { id: "view", label: "View as", block: viewForm(access) }
    ].filter(Boolean);
    dialog.open({ kicker: "NCFO // TERMINAL", title: "dtools", blocks: [{ type: "tabs", id: "dtools", tabs, active }] });
  }

  buttonEl.addEventListener("click", () => open());
  part(maintenanceEl, "control").addEventListener("click", () => open("maintenance"));
  part(stripEl, "change").addEventListener("click", () => open("view"));
  const switchTo = (next) => async ({ currentTarget }) => {
    currentTarget.disabled = true;
    await show(next()).catch(console.error);
    currentTarget.disabled = false;
  };
  part(stripEl, "end").addEventListener("click", switchTo(() => ""));
  for (const el of editingEls) el.addEventListener("click", switchTo(() => view === EDITING ? "" : EDITING));

  return { sync, get view() { return view; } };
}
