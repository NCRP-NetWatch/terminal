import { OPEN_NODES } from "../../access.js";
import { reloaded, writer } from "../../db.js";
import { getWorldDateLabel } from "../../rules/dates.js";
import { documentField } from "../../rules/markdown.js";
import { hasFigure, placeFigure } from "../../rules/manuals.js";
import { classificationField, reclassifyForm } from "../../ui/classification.js";
import { noticeBlock } from "../../ui/dialog.js";
import { button, compose, element, kickerOf, readout, strictest } from "../../ui/dom.js";
import { removalForm } from "../../ui/forms.js";
import { createManual } from "../../ui/manual.js";
import { renderMarkdown } from "../../ui/markdown.js";
import { covers, pageTarget } from "../../ui/pages.js";
import { linkRefs } from "../../ui/refs.js";

const PLACE = "manuals";
const NUMBERED = /^(\d+)\.\s+(.+)$/;
const FACT = /^(Where|Who):\s*(.+)$/;
const FIGURE = /^\[Figure:\s*(.+)\]$/;
const LINK = /\[\[([^[\]]+)\]\]/g;
const keyOf = (value) => value.replace(/\s+/g, "").toLowerCase();
const numberOf = (doc) => Number(NUMBERED.exec(doc.title)?.[1] ?? Infinity);
const ownerOf = (doc) => doc.places.find((place) => place !== PLACE) ?? "academy";
const nodeTitle = (id) => OPEN_NODES.find((node) => node.id === id)?.title ?? id;
const textLines = (node) => [...node.childNodes].reduce((all, child) => child.nodeName === "BR" ? [...all, ""] : [...all.slice(0, -1), all.at(-1) + child.textContent], [""]).map((line) => line.trim()).filter(Boolean);

export function createManuals({ feed, prepare, guideDialog, images, rootEl, dialog, rpc, getAccess, text, open }) {
  const kicker = kickerOf(rootEl);
  const can = (capability) => getAccess().can(capability);
  const maintains = (nodeId) => can("manuals.write") && (can("documents.manage") || can("academy.review") || can(`classify.${nodeId}`));
  const owners = () => OPEN_NODES.filter(({ id }) => maintains(id));
  const canEdit = (doc) => maintains(ownerOf(doc));
  const pictures = (doc) => images.of("manual", doc.id);
  const write = writer(rpc, feed.load);
  let docs = [];
  let parts = [];

  const manual = createManual({
    rootEl,
    key: "manuals",
    title: "Training Manuals",
    short: "manuals",
    missing: "No training manual is on file.",
    getAccess,
    openNode: open,
    clearanceOf: () => null,
    paged: true,
    outline: () => ({ cover: [], parts: compile((section) => manual.reveal(section.code)).map(withFrame) }),
    tools: () => owners().length ? [button("Add manual", () => openEditor())] : []
  });

  function whereOf(value) {
    const places = value.split(/\s*;\s*/).filter(Boolean);
    const node = compose("span", "manual-places", ...places.map((place) => {
      const target = pageTarget(place);
      if (!target || !getAccess().nodes.some(({ id }) => id === target[0])) return element("span", "", place);
      return Object.assign(button(place, () => open(...target), "link-button"), { title: `Open ${place}` });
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
        facts.push({ term, description: where ? where.node : value });
      }
      section.blocks.shift();
    }
    section.blocks = [facts.length && readout(facts, "readout manual-facts"), ...section.blocks.map((node) => {
      const caption = node.tagName === "P" && FIGURE.exec(node.textContent.trim())?.[1];
      return caption ? figureOf(doc, caption) : node;
    })].filter(Boolean);
  }

  function compile(follow) {
    const compiled = docs.map((doc) => {
      const [, code = "—", title = doc.title] = NUMBERED.exec(doc.title) ?? [];
      const item = { code, title, doc, clearance: getAccess().classification(doc.classification), blocks: [], sections: [], places: [] };
      for (const node of [...renderMarkdown(doc.body, 2).children]) {
        if (Number(node.dataset.level) <= 2) item.sections.push({ code: `${code}.${item.sections.length + 1}`, title: node.textContent.trim(), depth: 1, places: [], blocks: [], part: item });
        else (item.sections.at(-1) ?? item).blocks.push(node);
      }
      for (const section of [item, ...item.sections]) dress(section, doc);
      return item;
    });
    const targets = new Map(compiled.flatMap((item) => [...item.sections, item]).map((entry) => [keyOf(entry.title), entry]));
    const link = (label, name) => {
      const target = targets.get(name.toLowerCase());
      const title = label.slice(2, -2).trim();
      return target ? Object.assign(button(title, () => follow(target), "link-button"), { title: `Read ${target.code} ${target.title}` }) : title;
    };
    for (const entry of compiled.flatMap((item) => [item, ...item.sections])) for (const block of entry.blocks) linkRefs(block, link, LINK);
    return compiled;
  }

  function withFrame(item, index, all) {
    const { doc } = item;
    const next = all[index + 1];
    const actions = canEdit(doc) ? [["Edit", openEditor], ["Pictures", openPictures], ["Reclassify", openReclassify], ["Remove", openRemove]] : [];
    return {
      ...item,
      blocks: [
        compose("nav", "manual-tools", element("span", "data-label", `Kept by ${nodeTitle(ownerOf(doc))} · Revised ${getWorldDateLabel(doc.updated_at)}`), ...actions.map(([label, run]) => button(label, () => run(doc)))),
        doc.description && element("p", "intro", doc.description),
        ...item.blocks
      ].filter(Boolean),
      foot: next ? [compose("nav", "manual-next", button(`Next: ${next.code}. ${next.title}`, () => manual.reveal(next.code)))] : []
    };
  }

  function refresh() {
    parts = docs.map((doc) => ({ code: NUMBERED.exec(doc.title)?.[1] ?? "—", doc }));
    manual.update(docs.length ? { id: PLACE, title: "Training Manuals", updated_at: JSON.stringify(docs.map((doc) => [doc.id, doc.updated_at, doc.places, pictures(doc).map((image) => image.id)])) } : undefined);
  }

  const reveal = (id) => {
    const found = parts.find((entry) => entry.doc.id === id);
    if (found) manual.reveal(found.code);
  };

  async function change(name, args, id) {
    let saved;
    const notice = await write(name, args, (result) => { saved = result ?? id; });
    if (notice) return notice;
    dialog.close();
    reveal(saved);
  }

  const save = (doc, { title, description, body, places, classification = doc?.classification }) => change("schoolhouse_document_save", { p_id: doc?.id ?? null, p_title: title, p_description: description || null, p_body: body, p_classification: classification || null, p_seen: doc?.updated_at ?? null, p_places: places });
  const openForm = dialog.formIn(kicker);

  function openEditor(doc) {
    const [, number, title] = NUMBERED.exec(doc?.title ?? "") ?? [, Math.max(0, ...docs.map(numberOf).filter(Number.isFinite)) + 1, doc?.title ?? ""];
    openForm(doc ? doc.title : "Add manual", {
      submitLabel: doc ? "Save manual" : "Add manual",
      note: text("academy.manuals.writing"),
      fields: [
        { name: "number", label: "Number", type: "number", min: 1, max: 99, step: 1, value: number, required: true },
        { name: "owner", label: "Kept by", type: "select", value: doc ? ownerOf(doc) : (owners().find(({ id }) => id === "academy") ?? owners()[0]).id, options: owners().map(({ id, title: label }) => ({ value: id, label })) },
        { name: "title", label: "Title", maxLength: 110, value: title, required: true, wide: true },
        { name: "description", label: "What it covers", maxLength: 200, value: doc?.description ?? "", wide: true },
        ...(doc ? [] : [classificationField(getAccess(), "documents")]),
        documentField("body", "Manual", { value: doc?.body ?? "", required: true })
      ],
      run: ({ number: at, owner, title: name, ...values }) => save(doc, { ...values, title: `${Number(at)}. ${name.trim()}`, places: [owner, PLACE] })
    });
  }

  function openPictures(doc) {
    const item = compile(() => {}).find((entry) => entry.doc.id === doc.id);
    const onRemove = async (image) => {
      await images.remove(image);
      await images.load();
      refresh();
      openPictures(doc);
    };
    dialog.open({ kicker, title: doc.title, blocks: [
      { type: "content", heading: "Pictures", content: images.gallery(pictures(doc), { onRemove }) },
      { ...dialog.form({
        submitLabel: "Add picture",
        note: "The picture is shown at the end of the procedure chosen. To replace a picture, remove it and add the new one under the same caption.",
        fields: [
          { name: "section", label: "Procedure", type: "select", options: item.sections.map((section, index) => ({ value: String(index), label: `${section.code} ${section.title}` })), wide: true },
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

  const openReclassify = (doc) => openForm(doc.title, reclassifyForm(getAccess(), "documents", doc, (args) => change("reclassify", args, doc.id)));
  const openRemove = (doc) => openForm(doc.title, removalForm("manual", "Training Manuals", () => change("schoolhouse_document_remove", { p_id: doc.id, p_seen: doc.updated_at })));

  function showGuide(title, sections, back) {
    const entries = sections.map((section, index) => {
      const node = compose("details", "guide-entry", compose("summary", "sop-heading", element("span", "sop-code", section.code), element("span", "", section.title)), compose("div", "prose", ...section.blocks, compose("nav", "manual-next", button("Open in Training Manuals", () => { open("academy", PLACE); manual.reveal(section.code); }))));
      node.open = !index;
      return node;
    });
    const content = compose("div", "stack", back && compose("div", "document-toolbar", button(`← ${back.title}`, back.run)), ...entries);
    guideDialog.open({ kicker: "TRAINING MANUALS", title, clearance: strictest(sections.map((section) => section.part.clearance)), blocks: entries.length ? [{ type: "content", content }] : [noticeBlock("No manual covers this page yet", "ACADEMY keeps the manuals. Ask them to add one.")] });
  }

  async function guide(el) {
    const title = el.dataset.heading;
    const current = getAccess();
    const show = () => {
      const follow = (target) => showGuide(target.title, target.sections ?? [target], { title, run: show });
      showGuide(title, compile(follow).flatMap((item) => item.sections).filter((section) => section.places.some((place) => covers(place, el))));
    };
    try {
      await prepare();
      if (current !== getAccess()) return;
      refresh();
      show();
    } catch (error) {
      if (current === getAccess()) guideDialog.open({ kicker: "TRAINING MANUALS", title, blocks: [noticeBlock("Could not load the manuals", error.message)] });
    }
  }

  feed.listen((rows) => {
    docs = rows.toSorted((a, b) => numberOf(a) - numberOf(b) || a.title.localeCompare(b.title));
    refresh();
  });

  return {
    load: async () => { await prepare(); refresh(); },
    show: manual.show,
    hide: manual.hide,
    guide,
    reset() {
      docs = [];
      parts = [];
      manual.reset();
    }
  };
}
