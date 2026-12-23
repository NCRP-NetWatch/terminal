export const formTab = (id, label, submitLabel, block) => ({ id, label, block: { type: "form", submitLabel, ...block } });

export const portraitBlock = (images, id, name, onRemove) => ({ type: "content", area: "aside", content: images.frame(images.portraitOf("target", id), { size: "portrait", label: `File photo of ${name}`, onRemove }) });

export function galleryBlock(images, kind, id, name, onRemove) {
  const attachments = images.of(kind, id, "attachment");
  return attachments.length ? { type: "content", area: "aside", heading: "Images", content: images.gallery(attachments, { label: name, onRemove }) } : null;
}

export const imageTab = (images, onSubmit, note) => formTab("image", "Add image", "Upload image", {
  note,
  fields: [
    { name: "purpose", label: "Use as", type: "select", options: [{ value: "attachment", label: "Attachment" }, { value: "portrait", label: "File photo (replaces the current one)" }] },
    { name: "caption", label: "Caption", maxLength: 200, wide: true },
    images.field("Image", { required: true })
  ],
  onSubmit
});
