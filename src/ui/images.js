import { button, compose, element, itemVisual, toned } from "./dom.js";

const MB = 1048576;
const INPUT_LIMIT = 100 * MB;
const UNREADABLE = "This file is not an image the browser can read. Choose a PNG, JPEG, or WebP image.";
const THUMB = { edge: 320, quality: 0.78 };
const PROFILES = {
  portrait: { edge: 1024, quality: 0.82, budget: 0.4 * MB },
  item: { edge: 640, quality: 0.86, budget: 0.2 * MB, trim: true },
  attachment: { edge: 2560, quality: 0.86, budget: 1.5 * MB },
  evidence: { edge: 2560, quality: 0.86, budget: 1.5 * MB, full: { edge: 8192, quality: 0.92, budget: 8 * MB } }
};
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
const profileFor = (kind, purpose) => ["model", "part"].includes(kind) ? "item" : purpose === "portrait" ? "portrait" : kind === "evidence" ? "evidence" : "attachment";
const SIGNED_FOR = 3600;
const CACHE_FOR = "31536000";
const isImage = (file) => file && (!file.type || file.type.startsWith("image/")) && file.type !== "image/svg+xml";

async function encode(bitmap, edge, quality) {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = await canvas.convertToBlob({ type: "image/webp", quality });
  return { blob: webp.type === "image/webp" ? webp : await canvas.convertToBlob({ type: "image/jpeg", quality }), width: canvas.width, height: canvas.height };
}

async function fit(bitmap, { edge, quality, budget }) {
  for (let size = Math.min(edge, Math.max(bitmap.width, bitmap.height)); ; size *= 0.8) {
    for (const step of [0, 0.1, 0.2]) {
      const out = await encode(bitmap, size, quality - step);
      if (out.blob.size <= budget || size <= THUMB.edge) return out;
    }
  }
}

async function trim(bitmap) {
  const scale = Math.min(1, THUMB.edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const context = new OffscreenCanvas(width, height).getContext("2d");
  context.drawImage(bitmap, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (data[(y * width + x) * 4 + 3] < 8) continue;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  if (right <= left || right - left === width && bottom - top === height) return bitmap;
  const [x, y] = [Math.floor(left / scale), Math.floor(top / scale)];
  return createImageBitmap(bitmap, x, y, Math.min(bitmap.width - x, Math.ceil((right - left) / scale)), Math.min(bitmap.height - y, Math.ceil((bottom - top) / scale)));
}

async function process(file, name) {
  const profile = PROFILES[name];
  if (!isImage(file)) throw new Error(UNREADABLE);
  if (file.size > INPUT_LIMIT) throw new Error("This image is over 100 MB. Choose a smaller one.");
  const source = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error(UNREADABLE); });
  const bitmap = profile.trim ? await trim(source) : source;
  try {
    const display = await fit(bitmap, profile);
    const full = profile.full && Math.max(bitmap.width, bitmap.height) > Math.max(display.width, display.height) ? await fit(bitmap, profile.full) : null;
    return { display, thumb: await encode(bitmap, THUMB.edge, THUMB.quality), full, format: display.blob.type === "image/webp" ? "webp" : "jpeg" };
  } finally {
    source.close();
    bitmap.close();
  }
}

const prepared = new WeakMap();
function prepareImage(file, profile = "attachment") {
  const jobs = prepared.get(file) ?? new Map();
  prepared.set(file, jobs);
  if (!jobs.has(profile)) jobs.set(profile, process(file, profile).catch((error) => { jobs.delete(profile); throw error; }));
  return jobs.get(profile);
}

const watchers = new WeakMap();
const report = (file, text, tone) => watchers.get(file)?.(text, tone);

function pasteTarget(event) {
  const files = [...event.clipboardData?.files ?? []].filter(isImage);
  if (!files.length || (event.target.matches?.("input:not([type=file]), textarea, [contenteditable]") && event.clipboardData.types.includes("text/plain"))) return;
  for (let scope = event.target instanceof Element ? event.target : document.body; scope; scope = scope.parentElement) {
    const zones = [...scope.querySelectorAll(".image-drop")].filter((zone) => zone.checkVisibility() && !zone.input.disabled);
    if (!zones.length) continue;
    if (zones.length > 1) return;
    event.preventDefault();
    return zones[0].add(files);
  }
}

let listening = false;
export function imageDrop(input, profile = "attachment") {
  if (!listening) document.addEventListener("paste", pasteTarget);
  listening = true;
  input.accept = "image/*";
  let current = [];
  const previews = new Map();
  const strip = element("div", "image-strip");
  const say = (text = "") => toned(status, text && "danger").textContent = text;
  const status = element("small", "data-label");
  const zone = compose("div", "image-drop", input, element("span", "data-label", `or drop or paste ${input.multiple ? "images" : "an image"} here`), strip, status);
  zone.input = input;
  input.addEventListener("reload", () => set([...input.files]));

  function set(files) {
    for (const [file, url] of previews) if (!files.includes(file)) { URL.revokeObjectURL(url); previews.delete(file); }
    current = files;
    const list = new DataTransfer();
    for (const file of files) list.items.add(file);
    input.files = list.files;
    strip.replaceChildren(...files.map(preview));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function preview(file) {
    const img = Object.assign(element("img"), { alt: file.name, decoding: "async" });
    const state = element("small", "data-label");
    const node = compose("figure", "image-frame", compose("span", "", img), state, button("Remove", () => set(current.filter((item) => item !== file)), "image-remove"));
    node.dataset.size = "thumb";
    watchers.set(file, (text, tone) => toned(state, tone).textContent = text);
    if (previews.has(file)) img.src = previews.get(file);
    report(file, "Processing…");
    prepareImage(file, profile).then(({ thumb }) => {
      if (!current.includes(file)) return;
      if (!previews.has(file)) previews.set(file, URL.createObjectURL(thumb.blob));
      img.src = previews.get(file);
      report(file, "Ready");
    }, (error) => { set(current.filter((item) => item !== file)); say(error.message); });
    return node;
  }

  zone.add = (files) => {
    const images = [...files].filter(isImage);
    say(images.length < files.length ? UNREADABLE : "");
    if (!images.length || input.disabled) return;
    const fresh = images.filter((file) => !current.some((item) => item.name === file.name && item.size === file.size && item.type === file.type));
    set(input.multiple ? [...current, ...fresh] : images.slice(-1));
  };
  input.addEventListener("change", (event) => { if (event.isTrusted) zone.add([...input.files]); });
  zone.addEventListener("dragover", (event) => { if (input.disabled) return; event.preventDefault(); zone.dataset.over = ""; });
  zone.addEventListener("dragleave", () => delete zone.dataset.over);
  zone.addEventListener("drop", (event) => { event.preventDefault(); delete zone.dataset.over; zone.add(event.dataTransfer.files); });
  return zone;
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

  function visual(image, icon, large) {
    if (!image) return itemVisual({ icon });
    const node = itemVisual({ image: BLANK });
    urlOf(image.bucket, large || !image.thumb ? image.path : image.thumb).then((url) => { node.src = url; }, () => node.replaceWith(itemVisual({ icon })));
    return node;
  }

  async function upload({ kind, id, purpose = "attachment", file, caption = null }) {
    let slot = null;
    const put = (path, blob) => bucketOf(slot.bucket).upload(path, blob, { contentType: blob.type, cacheControl: CACHE_FOR }).then(({ error }) => { if (error) throw new Error(`Could not upload the image. ${error.message}`); });
    try {
      report(file, "Processing…");
      const prepared = await prepareImage(file, profileFor(kind, purpose));
      report(file, "Uploading…");
      slot = await rpc("image_reserve", { p_kind: kind, p_record: Number(id), p_purpose: purpose, p_format: prepared.format, p_original: prepared.full?.blob.type ?? null, p_caption: caption || null });
      void discard(slot.bucket, slot.stale);
      await Promise.all([put(slot.path, prepared.display.blob), put(slot.thumb, prepared.thumb.blob), slot.original && put(slot.original, prepared.full.blob)]);
      const { released } = await rpc("image_attach", { p_id: slot.id, p_width: prepared.display.width, p_height: prepared.display.height, p_bytes: prepared.display.blob.size });
      void discard(slot.bucket, released);
      report(file, "Uploaded");
      return slot.id;
    } catch (error) {
      report(file, "Not uploaded", "danger");
      if (slot) await rpc("image_remove", { p_id: slot.id }).then((paths) => discard(slot.bucket, paths), console.error);
      throw error;
    }
  }

  async function each(files, send, after) {
    const failed = [];
    for (const file of files) await send(file).catch((error) => failed.push(error));
    if (failed.length && failed.length === files.length) throw failed[0];
    await after?.();
    if (failed.length) return `${files.length - failed.length} of ${files.length} images uploaded. ${failed[0].message}`;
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
      if (image.original) urlOf(image.bucket, image.original).then((url) => meta.append(" · ", Object.assign(element("a", "", "Full size"), { href: url, target: "_blank", rel: "noopener" })), () => {});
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
    visual,
    gallery,
    upload,
    each,
    remove,
    field: (label = "Image", options = {}) => ({ name: "image", label, type: "file", wide: true, ...options })
  };
}
