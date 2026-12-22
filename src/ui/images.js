import { button, compose, element, toned } from "./dom.js";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
export const IMAGE_ACCEPT = ACCEPTED.join(", ");
const DISPLAY_EDGE = 1600;
const THUMB_EDGE = 320;
const MB = 1048576;
const LIMITS = { input: 20 * MB, display: 2 * MB, original: 8 * MB };
const SIGNED_FOR = 3600;
const CACHE_FOR = "31536000";

async function encode(bitmap, edge, quality) {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = await canvas.convertToBlob({ type: "image/webp", quality });
  return { blob: webp.type === "image/webp" ? webp : await canvas.convertToBlob({ type: "image/jpeg", quality }), width: canvas.width, height: canvas.height };
}

export async function prepareImage(file, { keepOriginal = false } = {}) {
  if (!file || !ACCEPTED.includes(file.type)) throw new Error("Choose a JPEG, PNG, or WebP image.");
  if (file.size > LIMITS.input) throw new Error("The image is over 20 MB. Choose a smaller one.");
  if (keepOriginal && file.size > LIMITS.original) throw new Error("Evidence originals are kept as uploaded, up to 8 MB. Choose a smaller file.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Could not read the image. Choose a JPEG, PNG, or WebP image."); });
  try {
    const display = await encode(bitmap, DISPLAY_EDGE, 0.85);
    if (display.blob.size > LIMITS.display) throw new Error("The image is over 2 MB after conversion. Crop it and try again.");
    return { display, thumb: await encode(bitmap, THUMB_EDGE, 0.8), original: keepOriginal ? file : null, format: display.blob.type === "image/webp" ? "webp" : "jpeg" };
  } finally {
    bitmap.close();
  }
}

export function createImages({ getSupabaseClient, rpc }) {
  let list = [];
  const urls = new Map();
  const queue = new Map();
  let queued = false;
  const bucketOf = (name) => getSupabaseClient().storage.from(name);
  const discard = (bucket, paths) => paths?.length ? bucketOf(bucket).remove(paths).catch(console.error) : null;

  function flush() {
    queued = false;
    const batch = [...queue.values()];
    queue.clear();
    for (const [bucket, entries] of Map.groupBy(batch, (entry) => entry.bucket)) {
      bucketOf(bucket).createSignedUrls(entries.map((entry) => entry.path), SIGNED_FOR).then(({ data, error }) => {
        if (error) throw error;
        const signed = new Map(data.map((row) => [row.path, row.signedUrl]));
        for (const entry of entries) signed.get(entry.path) ? entry.resolve(signed.get(entry.path)) : entry.reject(new Error("Image unavailable."));
      }).catch((error) => entries.forEach((entry) => entry.reject(error)));
    }
  }

  function urlOf(bucket, path) {
    const key = `${bucket}/${path}`;
    const cached = urls.get(key);
    if (cached && cached.until > Date.now()) return cached.url;
    const url = new Promise((resolve, reject) => queue.set(key, { bucket, path, resolve, reject }));
    urls.set(key, { url, until: Date.now() + (SIGNED_FOR - 300) * 1000 });
    url.catch(() => urls.delete(key));
    if (!queued) queueMicrotask(flush);
    queued = true;
    return url;
  }

  const of = (kind, id, purpose) => list.filter((image) => image.kind === kind && image.record_id === Number(id) && (!purpose || image.purpose === purpose));
  const portraitOf = (kind, id) => of(kind, id, "portrait").at(-1) ?? null;
  const byId = (id) => list.find((image) => image.id === id) ?? null;

  function removeButton(image, onRemove, node) {
    const control = button("Remove", async () => {
      control.disabled = true;
      try {
        await onRemove(image);
      } catch (error) {
        control.disabled = false;
        node.append(toned(element("small", "data-label", error.message), "danger"));
      }
    }, "image-remove");
    return control;
  }

  function frame(image, { size = "thumb", label = "", open = true, caption = true, onRemove } = {}) {
    const node = element("figure", "image-frame");
    node.dataset.size = size;
    if (!image) {
      node.dataset.empty = "";
      node.append(element("figcaption", "data-label", "No image on file"));
      return node;
    }
    const img = Object.assign(element("img"), { alt: label || image.caption || "", loading: "lazy", decoding: "async" });
    if (size === "full" && image.width && image.height) img.style.aspectRatio = `${image.width} / ${image.height}`;
    const holder = open ? Object.assign(element("a"), { target: "_blank", rel: "noopener" }) : element("span");
    holder.append(img);
    if (open) holder.setAttribute("aria-label", `Open ${label || "image"} full size in a new tab`);
    node.append(holder);
    if (caption && image.caption) node.append(element("figcaption", "", image.caption));
    const fail = () => { node.dataset.empty = ""; holder.replaceWith(element("figcaption", "data-label", "Image unavailable")); };
    urlOf(image.bucket, ["full", "portrait"].includes(size) || !image.thumb ? image.path : image.thumb).then((url) => { img.src = url; }, fail);
    if (open) urlOf(image.bucket, image.path).then((url) => { holder.href = url; }, () => {});
    if (onRemove && image.can_remove) node.append(removeButton(image, onRemove, node));
    return node;
  }

  async function upload({ kind, id, purpose = "attachment", file, keepOriginal = false, caption = null }) {
    const prepared = await prepareImage(file, { keepOriginal });
    const slot = await rpc("image_reserve", { p_kind: kind, p_record: Number(id), p_purpose: purpose, p_format: prepared.format, p_original: prepared.original?.type ?? null, p_caption: caption || null });
    void discard(slot.bucket, slot.stale);
    const put = (path, blob) => bucketOf(slot.bucket).upload(path, blob, { contentType: blob.type, cacheControl: CACHE_FOR }).then(({ error }) => { if (error) throw new Error(`Could not upload the image. ${error.message}`); });
    try {
      await Promise.all([put(slot.path, prepared.display.blob), put(slot.thumb, prepared.thumb.blob), slot.original && put(slot.original, prepared.original)]);
      const { released } = await rpc("image_attach", { p_id: slot.id, p_width: prepared.display.width, p_height: prepared.display.height, p_bytes: prepared.display.blob.size });
      void discard(slot.bucket, released);
      return slot.id;
    } catch (error) {
      await rpc("image_remove", { p_id: slot.id }).then((paths) => discard(slot.bucket, paths), console.error);
      throw error;
    }
  }

  async function remove(image) {
    await discard(image.bucket, await rpc("image_remove", { p_id: image.id }));
  }

  function gallery(images, { label = "", onRemove } = {}) {
    if (!images.length) return element("p", "form-note", "No images attached.");
    return compose("div", "image-strip", ...images.map((image) => {
      const node = frame(image, { label, onRemove });
      const meta = element("small", "data-label", image.uploaded_by_name ?? "");
      node.querySelector(".image-remove")?.before(meta) ?? node.append(meta);
      if (image.original) urlOf(image.bucket, image.original).then((url) => meta.append(" · ", Object.assign(element("a", "", "Original"), { href: url, target: "_blank", rel: "noopener" })), () => {});
      return node;
    }));
  }

  return {
    load: async () => { list = await rpc("terminal_images"); return list; },
    reset() { list = []; urls.clear(); },
    of,
    portraitOf,
    byId,
    frame,
    gallery,
    upload,
    remove,
    field: (label = "Image", options = {}) => ({ name: "image", label, type: "file", accept: IMAGE_ACCEPT, wide: true, ...options })
  };
}
