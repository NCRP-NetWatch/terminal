import { getRankIcon } from "./rank-icons.js";

const PLACEHOLDER_PATTERN = /\[[^\[\]\r\n]+\]/g;
const HTML_ESCAPE_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const ID_ATTRIBUTE = /\bid=(['"])([^'"]+)\1/g;
const URL_REFERENCE = /url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g;
const MANIFEST_URL = new URL("../../assets/badges/badges.json", import.meta.url).href;
export const GATEWAY_SVG_URL = new URL("gateway.svg", MANIFEST_URL).href;
const fetchCache = new Map();
let svgInstanceSequence = 0;

export function rewriteUrlReferences(text, idMap) {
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

const GATEWAY_PALETTE = {
  gold: { accent: "#ffd166", highlight: "#fff0a6" },
  blue: { accent: "#00f2fe", highlight: "#7bf0ff" },
  red: { accent: "#ff4766", highlight: "#ff8fa3" }
};

const RANK_PALETTES = {
  "section-chief": GATEWAY_PALETTE.gold,
  supervisor: GATEWAY_PALETTE.blue,
  "senior-agent": GATEWAY_PALETTE.blue,
  agent: GATEWAY_PALETTE.red,
  "probationary-agent": GATEWAY_PALETTE.red
};

function renderRankBadgeSvg(svgText, item) {
  const palette = RANK_PALETTES[item.iconId];
  if (!palette) throw new Error(`No color palette is configured for ${item.iconId}`);
  svgText = svgText.replaceAll("#RANK_ACCENT#", palette.accent).replaceAll("#RANK_HIGHLIGHT#", palette.highlight);
  svgText = svgText.replaceAll("GATEWAY_BACKGROUND_URL", GATEWAY_SVG_URL);
  const namedSvg = renderBadgeSvg(svgText, { "[RANK NAME]": item.label });
  const iconSlot = '<g id="rankIconSlot"></g>';
  if (!namedSvg.includes(iconSlot)) throw new Error("The shared rank badge is missing its icon slot");
  return namedSvg.replace(iconSlot, `<g transform="translate(450, 406)">${getRankIcon(item.iconId, palette.accent)}</g>`);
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

export async function loadBadgeEntries() {
  return Promise.all((await loadManifest()).map(({ id }) => loadBadge(id)));
}
