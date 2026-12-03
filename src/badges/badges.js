import { getRankIcon } from "./rank-icons.js";

const PLACEHOLDER_PATTERN = /\[[^\[\]\r\n]+\]/g;
const HTML_ESCAPE_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const ID_ATTRIBUTE = /\bid=(['"])([^'"]+)\1/g;
const URL_REFERENCE = /url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g;
const MANIFEST_URL = new URL("../../assets/badges/badges.json", import.meta.url).href;
const fetchCache = new Map();
let svgInstanceSequence = 0;

function rewriteUrlReferences(text, idMap) {
  return text.replace(URL_REFERENCE, (match, quote, id) => `url(${quote}#${idMap.get(id) ?? id}${quote})`);
}

export function renderBadgeSvg(svgText, values = {}) {
  return svgText.replace(PLACEHOLDER_PATTERN, (token) => {
    const value = String(values[token] ?? "");
    return value.replace(/[&<>"']/g, (character) => HTML_ESCAPE_ENTITIES[character]) || token;
  });
}

export function namespaceBadgeSvgIds(svgText) {
  const prefix = `badge-${++svgInstanceSequence}-`;
  const idMap = new Map([...svgText.matchAll(ID_ATTRIBUTE)].map((match) => [match[2], `${prefix}${match[2]}`]));
  if (!idMap.size) return svgText;

  return rewriteUrlReferences(svgText.replace(ID_ATTRIBUTE, (match, quote, id) => `id=${quote}${idMap.get(id)}${quote}`), idMap)
    .replace(/((?:xlink:)?href\s*=\s*['"])#([^'"]+)(['"])/g, (match, before, id, after) =>
      `${before}#${idMap.get(id) ?? id}${after}`)
    .replace(/\b(aria-labelledby|aria-describedby)\s*=\s*(['"])([^'"]+)\2/g, (match, attribute, quote, ids) =>
      `${attribute}=${quote}${ids.split(/\s+/).map((id) => idMap.get(id) ?? id).join(" ")}${quote}`);
}

export function getBadgeFields(svgText) {
  return [...new Set(svgText.match(PLACEHOLDER_PATTERN) ?? [])];
}

const BADGE_PALETTE = {
  gold: { accent: "#e0a63a", highlight: "#f6c65a", tone: "warning" },
  blue: { accent: "#27dfee", highlight: "#5fdbe6", tone: "case" },
  red: { accent: "#b8323a", highlight: "#e3a0a6", tone: "danger" }
};

const RANK_PALETTES = {
  "section-chief": BADGE_PALETTE.gold,
  supervisor: BADGE_PALETTE.blue,
  "senior-agent": BADGE_PALETTE.blue,
  agent: BADGE_PALETTE.red,
  "probationary-agent": BADGE_PALETTE.red
};

export const getRankTone = (rankKey) => (RANK_PALETTES[rankKey] ?? BADGE_PALETTE.blue).tone;

function renderRankBadgeSvg(svgText, item) {
  const palette = RANK_PALETTES[item.iconId];
  if (!palette) throw new Error(`No color palette is configured for ${item.iconId}`);
  svgText = svgText.replaceAll("#RANK_ACCENT#", palette.accent).replaceAll("#RANK_HIGHLIGHT#", palette.highlight);
  const namedSvg = renderBadgeSvg(svgText, { "[RANK NAME]": item.label });
  const iconSlot = '<g id="rankIconSlot"></g>';
  if (!namedSvg.includes(iconSlot)) throw new Error("The shared rank badge is missing its icon slot");
  return namedSvg.replace(iconSlot, getRankIcon(item.iconId));
}

export function fetchText(url) {
  if (!fetchCache.has(url)) {
    fetchCache.set(url, fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
        return response.text();
      })
      .catch((error) => {
        fetchCache.delete(url);
        throw error;
      }));
  }
  return fetchCache.get(url);
}

const loadManifest = async () => JSON.parse(await fetchText(MANIFEST_URL));

export async function loadBadge(id) {
  const item = (await loadManifest()).find((badge) => badge.id === id);
  if (!item) return null;

  const template = await fetchText(new URL(item.file, MANIFEST_URL).href);
  return { ...item, svgText: item.iconId ? renderRankBadgeSvg(template, item) : template };
}

export async function loadGatehouseSvg() {
  const gateway = new DOMParser().parseFromString((await loadBadge("gateway")).svgText, "image/svg+xml");
  const art = ["defs", "#tower-footing", "#watchtower-monolith", "#surveillance-beacon", "#mainframe-header"].map((selector) => gateway.querySelector(selector).outerHTML);
  return namespaceBadgeSvgIds(`<svg viewBox="286 62 328 624" preserveAspectRatio="xMidYMax">${art.join("")}</svg>`);
}

export async function loadBadgeEntries() {
  return Promise.all((await loadManifest()).map(({ id }) => loadBadge(id)));
}
