import { NODES } from "../access.js";
import { getRankIcon } from "./rank-icons.js";

const PLACEHOLDER_PATTERN = /\[[^\[\]\r\n]+\]/g;
const HTML_ESCAPE_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const ID_OR_REFERENCE = /\bid="|url\(#|href="#/g;
const MANIFEST_URL = new URL("../../assets/badges/badges.json", import.meta.url).href;
const GATEHOUSE_URL = new URL("../../assets/brand/gatehouse.svg", import.meta.url).href;
const fetchCache = new Map();
let svgInstanceSequence = 0;

function fillPlaceholders(svgText, values = {}) {
  return svgText.replace(PLACEHOLDER_PATTERN, (token) => {
    if (!Object.hasOwn(values, token)) return token;
    const value = String(values[token] ?? "");
    return value.replace(/[&<>"']/g, (character) => HTML_ESCAPE_ENTITIES[character]);
  });
}

function namespaceSvgIds(svgText) {
  const prefix = `badge-${++svgInstanceSequence}-`;
  return svgText.replace(ID_OR_REFERENCE, (match) => `${match}${prefix}`);
}

export function renderBadgeSvg(svgText, values) {
  // The centered nameplate has 680 SVG units between its side margins.
  if ([...String(values?.["[AGENT NAME]"] ?? "").toUpperCase()].length > 26) {
    svgText = svgText.replace(/(<text\b[^>]*text-anchor="middle"[^>]*)(>\[AGENT NAME\]<\/text>)/, '$1 textLength="680" lengthAdjust="spacingAndGlyphs"$2');
  }
  return fillPlaceholders(namespaceSvgIds(svgText), values);
}

export function getBadgeFields(svgText) {
  return [...new Set(svgText.match(PLACEHOLDER_PATTERN) ?? [])];
}

const BADGE_PALETTE = {
  gold: { accent: "#e0a63a", highlight: "#f6c65a", tone: "warning" },
  blue: { accent: "#27dfee", highlight: "#5fdbe6", tone: "case" },
  red: { accent: "#b8323a", highlight: "#e3a0a6", tone: "danger" },
  ncpd: { accent: "#f0b537", highlight: "#38a9ff", tone: "case" }
};

const RANK_PALETTES = {
  sac: BADGE_PALETTE.gold,
  ssa: BADGE_PALETTE.gold,
  "special-agent": BADGE_PALETTE.blue,
  "senior-agent": BADGE_PALETTE.blue,
  agent: BADGE_PALETTE.red,
  "probationary-agent": BADGE_PALETTE.red,
  "ncpd-command": BADGE_PALETTE.ncpd,
  "ncpd-netsec": BADGE_PALETTE.ncpd
};

export const getRankTone = (rankKey) => (RANK_PALETTES[rankKey] ?? BADGE_PALETTE.blue).tone;

export const titled = ({ title, agentName }) => [title, agentName].filter(Boolean).join(" ");

export const badgeNodes = NODES;

async function building(node) {
  const svg = await fetchText(new URL(`../../assets/icons/${node.icon}.svg`, import.meta.url).href);
  return svg.trim().replace(/^<svg [^>]*>/, "").replace(/<\/svg>$/, "")
    .replace(/<defs>[\s\S]*?<\/defs>|#000/g, (part) => part === "#000" ? "#340d11" : part);
}

export function withBuildings(template, artwork, ids = []) {
  const selected = badgeNodes.filter(({ id }) => ids.includes(id))
    .sort((a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)));
  const size = selected.length === 1 ? 92 : Math.min(74, 224 / selected.length);
  const icons = selected.map(({ id }, index) => {
    const x = (index - selected.length / 2) * size;
    return namespaceSvgIds(`<g transform="translate(${x} ${-size / 2}) scale(${size / 48})" fill="none" stroke="#340d11" stroke-linejoin="round" stroke-linecap="round">${artwork.get(id)}</g>`);
  });
  return template.replace('<g id="rankIconSlot"></g>', icons.join(""));
}

function renderRankBadgeSvg(svgText, item, iconId) {
  const palette = RANK_PALETTES[item.id];
  if (!palette) throw new Error(`No color palette is configured for ${item.id}`);
  svgText = svgText.replaceAll("#RANK_ACCENT#", palette.accent).replaceAll("#RANK_HIGHLIGHT#", palette.highlight);
  if (item.nodeBadge && item.label.length >= 18) {
    svgText = svgText.replace(">[RANK NAME]</text>", ' textLength="416" lengthAdjust="spacingAndGlyphs">[RANK NAME]</text>');
  }
  const namedSvg = fillPlaceholders(svgText, { "[RANK NAME]": item.label });
  const iconSlot = '<g id="rankIconSlot"></g>';
  if (!namedSvg.includes(iconSlot)) throw new Error("The shared rank badge is missing its icon slot");
  return item.nodeBadge ? namedSvg : namedSvg.replace(iconSlot, getRankIcon(iconId, item.iconId));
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

let manifestRequest;
const loadManifest = () => manifestRequest ??= fetchText(MANIFEST_URL).then(JSON.parse).catch((error) => {
  manifestRequest = undefined;
  fetchCache.delete(MANIFEST_URL);
  throw error;
});

export async function loadBadge(id, assignments, titleKey) {
  const legacy = { "section-chief": "SECTION CHIEF", supervisor: "SUPERVISOR" };
  const manifest = await loadManifest();
  const item = Object.hasOwn(legacy, id)
    ? { ...manifest.find((badge) => badge.id === (id === "supervisor" ? "special-agent" : "ssa")), label: legacy[id] }
    : manifest.find((badge) => badge.id === id);
  if (!item) return null;

  const template = await fetchText(new URL(item.file, MANIFEST_URL).href);
  const iconId = titleKey ?? (typeof assignments === "string" ? assignments : undefined);
  const svgText = item.iconId || item.nodeBadge ? renderRankBadgeSvg(template, item, iconId) : template;
  if (!item.nodeBadge) return { ...item, svgText };
  const nodes = Array.isArray(assignments) ? assignments : [assignments];
  const artwork = await loadBuildings(badgeNodes.filter(({ id }) => nodes.includes(id)));
  return { ...item, template: svgText, svgText: withBuildings(svgText, artwork, nodes) };
}

export async function loadOwnBadge(access) {
  const badge = access.rankKey && await loadBadge(access.rankKey, access.badgeNodes, access.titleKey);
  return badge && { ...badge, svgText: renderBadgeSvg(badge.svgText, { "[AGENT NAME]": titled(access) }) };
}

export const loadGatehouseSvg = async () => namespaceSvgIds(await fetchText(GATEHOUSE_URL));

const loadBuildings = async (nodes) => new Map(await Promise.all(nodes.map(async (node) => [node.id, await building(node)])));

export async function loadBadgeEntries() {
  const [manifest, buildings] = await Promise.all([loadManifest(), loadBuildings(badgeNodes)]);
  return Promise.all(manifest.map(async ({ id, nodeBadge }) => ({
    ...await loadBadge(id), buildings: nodeBadge ? buildings : null
  })));
}
