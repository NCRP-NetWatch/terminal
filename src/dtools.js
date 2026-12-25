import { NODES } from "./access.js";
import { part, toned } from "./ui/dom.js";
import { setOptions } from "./ui/fields.js";
import { showField } from "./ui/forms.js";

const KEY = "netwatch:view";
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

export function createDtools({ buttonEl, maintenanceEl, stripEl, dialog, maintenance, getAccess, refresh }) {
  let view = stored();

  function sync(access) {
    view = access.view;
    const [rank, assignment] = view.split("/");
    buttonEl.hidden = !access.can("maintenance.control") && !access.views.length;
    stripEl.hidden = !view;
    if (view) part(stripEl, "name").textContent = nameOf(access.views.find(({ key }) => key === rank), assignment);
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
    if (getAccess().view === next) return;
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
  part(stripEl, "end").addEventListener("click", async ({ currentTarget }) => {
    currentTarget.disabled = true;
    await show("").catch(console.error);
    currentTarget.disabled = false;
  });

  return { sync, get view() { return view; } };
}
