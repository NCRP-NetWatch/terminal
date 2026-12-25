import { OPEN_NODES } from "../../access.js";
import { reloaded, writer } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { setOptions } from "../../ui/fields.js";
import { documentField } from "../../rules/markdown.js";
import { hasFigure, placeFigure } from "../../rules/manuals.js";
import { classificationField, readMark, recordMark } from "../../ui/classification.js";
import { noticeBlock } from "../../ui/dialog.js";
import { actionBar, button, compose, element, kickerOf, part, readout } from "../../ui/dom.js";
import { strictest } from "../../rules/classification.js";
import { removalForm } from "../../ui/forms.js";
import { renderMarkdown } from "../../ui/markdown.js";
import { covers, pageTarget } from "../../ui/pages.js";
import { linkRefs } from "../../ui/refs.js";
import { createReader, readerKey } from "./manual-reader.js";

const PLACE = "manuals";
const PLACED = /^(\d+)\.(\d+)\s+(.+)$/;
const FACT = /^(Where|Who):\s*(.+)$/;
const FIGURE = /^\[Figure:\s*(.+)\]$/;
const LINK = /\[\[([^[\]]+)\]\]/g;
const keyOf = (value) => value.replace(/\s+/g, "").toLowerCase();
const placeOf = (doc) => {
  const [, group = Infinity, position = Infinity, title = doc.title] = PLACED.exec(doc.title) ?? [];
  return { group: Number(group), position: Number(position), title };
};
const byPlace = (a, b) => a.group - b.group || a.position - b.position || a.title.localeCompare(b.title);
const ownerOf = (doc) => doc.places.find((place) => place !== PLACE) ?? "academy";
const nodeTitle = (id) => OPEN_NODES.find((node) => node.id === id)?.title ?? id;
const textOf = (node) => { const parts = node.querySelectorAll("li, th, td, p"); return parts.length ? [...parts].map((item) => item.textContent).join(" ") : node.textContent; };
const textLines = (node) => [...node.childNodes].reduce((all, child) => child.nodeName === "BR" ? [...all, ""] : [...all.slice(0, -1), all.at(-1) + child.textContent], [""]).map((line) => line.trim()).filter(Boolean);

export function createManuals({ feed, prepare, guideDialog, images, rootEl, dialog, rpc, getAccess, text, open, openRecord }) {
  const kicker = kickerOf(rootEl);
  const can = (capability) => getAccess().can(capability);
  const maintains = (nodeId) => can("manuals.write") && (can("documents.manage") || can("academy.review") || can(`classify.${nodeId}`));
  const owners = () => OPEN_NODES.filter(({ id }) => maintains(id));
  const canEdit = (doc) => maintains(ownerOf(doc));
  const pictures = (doc) => images.of("manual", doc.id);
  const write = writer(rpc, feed.load);
  const groupNames = () => text("academy.manuals.groups").split("\n").filter(Boolean);
  let docs = [];
  let shown = "";

  const reader = createReader({
    rootEl,
    missing: "No training manual is on file.",
    groupName: (group) => groupNames()[group - 1] ?? "Other manuals",
    footer: footerOf,
    keeper: ({ doc }) => nodeTitle(ownerOf(doc)),
    open: openManual
  });
  const addEl = part(rootEl, "add");
  addEl.addEventListener("click", () => openEditor());

  function openManual(key) { openRecord(key, "academy", PLACE); }

  function whereOf(value) {
    const places = value.split(/\s*;\s*/).filter(Boolean);
    const node = compose("span", "manual-places", ...places.map((place) => {
      const target = pageTarget(place);
      if (!target || !getAccess().nodes.some(({ id }) => id === target[0])) return element("span", "", place);
      return Object.assign(button(place, () => open(...target)), { title: `Open ${place}` });
    }));
    return { places, node };
  }

  function figureOf(doc, caption) {
    const image = pictures(doc).findLast((entry) => keyOf(entry.caption ?? "") === keyOf(caption));
    if (image) return images.frame(image, { size: "full", label: caption });
    return canEdit(doc) && element("p", "form-note", `Picture not on file: ${caption}`);
  }

  function dress(section, doc) {
    const facts = [];
    while (section.blocks[0]?.tagName === "P") {
      const found = textLines(section.blocks[0]).map((line) => FACT.exec(line));
      if (!found.length || !found.every(Boolean)) break;
      for (const [, term, value] of found) {
        const where = term === "Where" && whereOf(value);
        if (where) section.places.push(...where.places);
        else section.who = value;
        facts.push({ term, description: where ? where.node : value });
      }
      section.blocks.shift();
    }
    section.text = section.blocks.filter((node) => !FIGURE.test(node.textContent.trim())).map(textOf).join(" ").replace(/\[\[|\]\]/g, "").replace(/\s+/g, " ").trim();
    section.blocks = [facts.length && readout(facts, "readout manual-facts"), ...section.blocks.map((node) => {
      const caption = node.tagName === "P" && FIGURE.exec(node.textContent.trim())?.[1];
      if (caption) return figureOf(doc, caption);
      if (node.tagName === "P" && node.childNodes.length === 1 && node.firstChild.nodeName === "STRONG") return element("h4", "", node.textContent);
      return node;
    })].filter(Boolean);
  }

  function compile(onFollow) {
    const compiled = docs.map((doc) => {
      const manual = { ...placeOf(doc), id: doc.id, doc, description: doc.description, clearance: getAccess().marks.of(doc.classification), blocks: [], tasks: [], places: [], refs: new Map() };
      for (const node of [...renderMarkdown(doc.body, 2).children]) {
        if (Number(node.dataset.level) <= 2) manual.tasks.push({ title: node.textContent.trim(), places: [], blocks: [], manual });
        else (manual.tasks.at(-1) ?? manual).blocks.push(node);
      }
      for (const section of [manual, ...manual.tasks]) dress(section, doc);
      return manual;
    }).sort(byPlace);
    const entries = compiled.flatMap((manual) => [manual, ...manual.tasks]);
    const targets = new Map(entries.toReversed().map((entry) => [keyOf(entry.title), entry]));
    const linkFrom = (entry) => (label, name) => {
      const target = targets.get(name.toLowerCase());
      const title = label.slice(2, -2).trim();
      const [from, to] = [entry, target].map((item) => item?.manual ?? item);
      if (to && to !== from) from.refs.set(to, target.title);
      return target ? Object.assign(button(title, () => onFollow(target), "link-button"), { title: `Open ${target.title}` }) : title;
    };
    for (const entry of entries) for (const block of entry.blocks) linkRefs(block, linkFrom(entry), LINK);
    return compiled;
  }

  function footerOf({ doc }) {
    const actions = canEdit(doc) ? [["Edit", openEditor], ["Pictures", openPictures], ["Remove", openRemove]] : [];
    return compose("footer", "manual-footer", element("span", "data-label", `Kept by ${nodeTitle(ownerOf(doc))} · Revised ${getWorldDateLabel(doc.updated_at)}`), ...(canEdit(doc) ? [recordMark("documents", doc, placeOf(doc).title, (args) => change("reclassify", args, doc.id))] : []), ...actions.map(([label, run]) => button(label, () => run(doc))));
  }

  function refresh() {
    const stamp = JSON.stringify([groupNames(), docs.map((doc) => [doc.id, doc.updated_at, doc.places, pictures(doc).map((image) => image.id)])]);
    if (stamp === shown) return;
    shown = stamp;
    addEl.hidden = !owners().length;
    reader.update(compile(openReference));
  }

  async function change(name, args, id) {
    let saved;
    const notice = await write(name, args, (result) => { saved = result ?? id; });
    if (notice) return notice;
    dialog.close();
    if (id == null && docs.some((doc) => doc.id === saved)) openManual(String(saved));
  }

  const save = (doc, { title, description, body, places, classification }) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description || null, p_body: body, p_classification: readMark(classification) ?? null, p_seen: doc?.updated_at ?? null, p_places: places });
  const openForm = dialog.formIn(kicker);

  const manualClass = (owner = "academy") => classificationField("documents", { owner });

  function openEditor(doc) {
    const names = groupNames();
    const current = doc ? placeOf(doc) : { group: 1, position: "", title: "" };
    openForm(doc ? current.title : "Add manual", {
      submitLabel: doc ? "Save manual" : "Add manual",
      note: text("academy.manuals.writing"),
      fields: [
        { name: "group", label: "Group", type: "select", value: String(Number.isFinite(current.group) ? current.group : 1), options: names.map((label, index) => ({ value: String(index + 1), label })) },
        { name: "position", label: "Position in the group", type: "number", min: 1, max: 99, step: 1, value: Number.isFinite(current.position) ? current.position : "", required: true },
        { name: "owner", label: "Kept by", type: "select", value: doc ? ownerOf(doc) : (owners().find(({ id }) => id === "academy") ?? owners()[0]).id, options: owners().map(({ id, title: label }) => ({ value: id, label })) },
        { name: "title", label: "Title", maxLength: 110, value: current.title, required: true, wide: true },
        { name: "description", label: "What it covers", maxLength: 200, value: doc?.description ?? "", wide: true },
        ...(doc ? [] : [manualClass()]),
        documentField("body", "Manual", { value: doc?.body ?? "", required: true })
      ],
      onChange: ({ owner }, form) => { if (!doc) setOptions(form.elements.classification, manualClass(owner).options); },
      run: ({ group, position, owner, title, ...values }) => save(doc, { ...values, title: `${group}.${Number(position)} ${title.trim()}`, places: [owner, PLACE] })
    });
  }

  function openPictures(doc) {
    const { tasks } = compile(() => {}).find((manual) => manual.id === doc.id);
    const onRemove = async (image) => {
      await images.remove(image);
      await images.load();
      refresh();
      openPictures(doc);
    };
    dialog.open({ kicker, title: placeOf(doc).title, blocks: [
      { type: "content", heading: "Pictures", content: images.gallery(pictures(doc), { onRemove }) },
      { ...dialog.form({
        submitLabel: "Add picture",
        note: "The picture is shown at the end of the task chosen. To replace a picture, remove it and add the new one under the same caption.",
        fields: [
          { name: "section", label: "Task", type: "select", options: tasks.map((task, index) => ({ value: String(index), label: task.title })), wide: true },
          { name: "caption", label: "Caption", maxLength: 200, required: true, wide: true },
          images.field("Picture", { required: true })
        ],
        run: async ({ section, caption, image }) => {
          await images.upload({ kind: "manual", id: doc.id, file: [image].flat()[0], caption: caption.trim() });
          await reloaded(images.load);
          refresh();
          if (!hasFigure(doc.body, caption)) return save(doc, { ...doc, body: placeFigure(doc.body, Number(section), caption) });
          dialog.close();
        }
      }), heading: "Add a picture" }
    ] });
  }

  const openRemove = (doc) => openForm(placeOf(doc).title, removalForm("manual", "Training Manuals", () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  function showGuide(title, tasks, back) {
    const entries = tasks.map((task, index) => {
      const page = compose("div", "prose manual-page", ...task.blocks, compose("nav", "manual-turn", button("Open in Training Manuals", () => openManual(readerKey(task)))));
      if (tasks.length === 1 && task.title === title) return page;
      return Object.assign(compose("details", "guide-entry", element("summary", "", task.title), page), { open: !index });
    });
    const content = compose("div", "stack", ...(back ? actionBar([[`← ${back.title}`, back.run]]) : []), ...entries);
    guideDialog.open({ kicker: "TRAINING MANUALS", title, clearance: strictest(tasks.map((task) => task.manual.clearance)), blocks: entries.length ? [{ type: "content", content }] : [noticeBlock("No manual covers this page yet", "ACADEMY keeps the manuals. Ask them to add one.")] });
  }

  function openWindow(title, isShown) {
    const step = (target) => showGuide(target.title, target.tasks ?? [target], { title, run: show });
    const show = () => showGuide(title, compile(step).flatMap((manual) => manual.tasks).filter(isShown));
    show();
  }

  const openReference = ({ id, title, manual }) => openWindow(title, (task) => manual ? task.manual.id === manual.id && task.title === title : task.manual.id === id);

  async function guide(el) {
    const title = el.dataset.heading;
    const current = getAccess();
    try {
      await prepare();
      if (current !== getAccess()) return;
      refresh();
      openWindow(title, (task) => task.places.some((place) => covers(place, el)));
    } catch (error) {
      if (current === getAccess()) guideDialog.open({ kicker: "TRAINING MANUALS", title, blocks: [noticeBlock("Could not load the manuals", error.message)] });
    }
  }

  feed.listen((rows) => {
    docs = rows;
    refresh();
  });

  return {
    load: async () => { await prepare(); refresh(); },
    render: reader.draw,
    guide,
    reset() {
      docs = [];
      shown = "";
      reader.reset();
    }
  };
}
