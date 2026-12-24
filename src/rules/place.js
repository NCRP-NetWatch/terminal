import { NODES } from "../access.js";

const HASH = /^#((?:\/[a-z]+)+)(?::(.+))?$/;

export const restrictedIn = (path) => NODES.find((node) => node.restricted && path.includes(node.id));

export function hashOf(path, record) {
  const hidden = path.indexOf(restrictedIn(path)?.id);
  return hidden < 0 ? `#/${path.join("/")}${record ? `:${encodeURIComponent(record.key).replace(/%2F|%3A/g, decodeURIComponent)}` : ""}` : `#/${path.slice(0, hidden).join("/")}`;
}

export function placeIn(hash) {
  const [, path, key] = HASH.exec(hash) ?? [];
  if (!path) return null;
  try {
    return { path: path.slice(1).split("/"), record: key ? { key: decodeURIComponent(key), label: "" } : null };
  } catch {
    return null;
  }
}

const isRecord = (a, b) => String(a?.key ?? "") === String(b?.key ?? "");
export const samePlace = (a, b) => a.path.join("/") === b.path.join("/") && isRecord(a.record, b.record);

export function trailTo(place, from) {
  const steps = [...from.trail, { path: from.path, record: from.record, label: from.label, at: from.at }];
  const met = steps.findIndex((step) => samePlace(step, place));
  return met < 0 ? steps : steps.slice(0, met);
}
