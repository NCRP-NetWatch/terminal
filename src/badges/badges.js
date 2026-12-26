import { NODES } from "../access.js";
import { getRankIcon } from "./rank-icons.js";

const PLACEHOLDER_PATTERN = /\[[^[\]\r\n]+\]/g;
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
  if ([...String(values?.["[AGENT NAME]"] ?? "").toUpperCase()].length > 26) {
    svgText = svgText.replace(/(<text\b[^>]*text-anchor="middle"[^>]*)(>\[AGENT NAME\]<\/text>)/, '$1 textLength="680" lengthAdjust="spacingAndGlyphs"$2');
  }
  return fillPlaceholders(namespaceSvgIds(svgText), values);
}

export function getBadgeFields(svgText) {
  return [...new Set(svgText.match(PLACEHOLDER_PATTERN) ?? [])];
}

const COLOR_TOKEN = /#([A-Z_]+)#/g;
const CARD = {
  FIELD: "#96353a", FIELD_MID: "#742a2f", FIELD_EDGE: "#4b1c21", SPINE: "#3c1e21", PRINT: "#f2c8ca",
  GLOBE: "#cf474d", GLOBE_WIRE: "#d9585d", MARK: "#27dfee",
  STRIP: "#61c1c8", STRIP_SHADE: "#a6a8ad", STRIP_LIGHT: "#b4dfe1", STRIP_LINE: "#3f8790"
};
const NCPD = { tone: "case", RANK_ACCENT: "#f0b537", RANK_HIGHLIGHT: "#38a9ff" };
const RANK_PALETTES = {
  sac: { ...CARD, tone: "warning", RANK_ACCENT: "#e8b04a", RANK_HIGHLIGHT: "#ffd77a", FIELD: "#4a1418", FIELD_MID: "#2a0b0f", FIELD_EDGE: "#120508", SPINE: "#1a0a0c", PRINT: "#f0c878", GLOBE: "#a3282e", GLOBE_WIRE: "#c98a3c", MARK: "#fff0c4", STRIP: "#e0a63a", STRIP_SHADE: "#c99a4c", STRIP_LIGHT: "#ffe2a0", STRIP_LINE: "#8a5a18" },
  ssa: { ...CARD, tone: "warning", RANK_ACCENT: "#e0a63a", RANK_HIGHLIGHT: "#f6c65a", FIELD: "#7c2429", FIELD_MID: "#561a1f", FIELD_EDGE: "#300f14", SPINE: "#2c1215" },
  "special-agent": { ...CARD, tone: "case", RANK_ACCENT: "#27dfee", RANK_HIGHLIGHT: "#5fdbe6" },
  "senior-agent": { ...CARD, tone: "case", RANK_ACCENT: "#5fc4cc", RANK_HIGHLIGHT: "#5fdbe6" },
  agent: { ...CARD, tone: "danger", RANK_ACCENT: "#e3a0a6", RANK_HIGHLIGHT: "#e3a0a6" },
  "probationary-agent": { ...CARD, tone: "danger", RANK_ACCENT: "#9b6a6e", RANK_HIGHLIGHT: "#c79a9e", FIELD: "#6d4144", FIELD_MID: "#553437", FIELD_EDGE: "#3a2427", GLOBE: "#8d4a4e", GLOBE_WIRE: "#a5666a", MARK: "#c9d4d6", STRIP: "#8fa3a6", STRIP_SHADE: "#a09b9d", STRIP_LIGHT: "#c5d0d1", STRIP_LINE: "#66797c" },
  "ncpd-command": NCPD,
  "ncpd-netsec": NCPD
};

export const getRankTone = (rankKey) => (RANK_PALETTES[rankKey] ?? RANK_PALETTES["special-agent"]).tone;

export const titled = ({ title, agentName }) => [title, agentName].filter(Boolean).join(" ");

async function building(node) {
  const svg = await fetchText(new URL(`../../assets/icons/${node.icon}.svg`, import.meta.url).href);
  return svg.trim().replace(/^<svg [^>]*>/, "").replace(/<\/svg>$|<metadata>[\s\S]*?<\/metadata>/g, "")
    .replace(/<defs>[\s\S]*?<\/defs>|#000/g, (part) => part === "#000" ? "#340d11" : part);
}

export function withBuildings(template, artwork, ids = []) {
  const selected = NODES.filter(({ id }) => ids.includes(id))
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
  svgText = svgText.replace(COLOR_TOKEN, (token, name) => palette[name] ?? token).replaceAll("RANK_KEY", item.id);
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

export async function loadBadge(id, nodes = [], titleKey) {
  const manifest = await loadManifest();
  const item = manifest.find((badge) => badge.id === id);
  if (!item) return null;

  const template = await fetchText(new URL(item.file, MANIFEST_URL).href);
  const svgText = item.iconId || item.nodeBadge ? renderRankBadgeSvg(template, item, titleKey) : template;
  if (!item.nodeBadge) return { ...item, svgText };
  const artwork = await loadBuildings(NODES.filter(({ id }) => nodes.includes(id)));
  return { ...item, template: svgText, svgText: withBuildings(svgText, artwork, nodes) };
}

export async function loadOwnBadge(access) {
  const badge = access.rankKey && await loadBadge(access.rankKey, access.badgeNodes, access.titleKey);
  return badge && { ...badge, svgText: renderBadgeSvg(badge.svgText, { "[AGENT NAME]": titled(access) }) };
}

export const loadGatehouseSvg = async () => namespaceSvgIds(await fetchText(GATEHOUSE_URL));

const loadBuildings = async (nodes) => new Map(await Promise.all(nodes.map(async (node) => [node.id, await building(node)])));

export async function loadBadgeEntries() {
  const [manifest, buildings] = await Promise.all([loadManifest(), loadBuildings(NODES)]);
  return Promise.all(manifest.map(async ({ id, nodeBadge }) => ({
    ...await loadBadge(id), buildings: nodeBadge ? buildings : null
  })));
}
