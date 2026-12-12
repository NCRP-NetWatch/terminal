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
    const value = String(values[token] ?? "");
    return value.replace(/[&<>"']/g, (character) => HTML_ESCAPE_ENTITIES[character]) || token;
  });
}

function namespaceSvgIds(svgText) {
  const prefix = `badge-${++svgInstanceSequence}-`;
  return svgText.replace(ID_OR_REFERENCE, (match) => `${match}${prefix}`);
}

export const renderBadgeSvg = (svgText, values) => fillPlaceholders(namespaceSvgIds(svgText), values);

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
  "section-chief": BADGE_PALETTE.gold,
  supervisor: BADGE_PALETTE.blue,
  "senior-agent": BADGE_PALETTE.blue,
  agent: BADGE_PALETTE.red,
  "probationary-agent": BADGE_PALETTE.red,
  "ncpd-command": BADGE_PALETTE.ncpd,
  "ncpd-netsec": BADGE_PALETTE.ncpd
};

export const getRankTone = (rankKey) => (RANK_PALETTES[rankKey] ?? BADGE_PALETTE.blue).tone;

export const titled = ({ title, agentName }) => [title, agentName].filter(Boolean).join(" ");

function renderRankBadgeSvg(svgText, item, iconId) {
  const palette = RANK_PALETTES[item.id];
  if (!palette) throw new Error(`No color palette is configured for ${item.id}`);
  svgText = svgText.replaceAll("#RANK_ACCENT#", palette.accent).replaceAll("#RANK_HIGHLIGHT#", palette.highlight);
  const namedSvg = fillPlaceholders(svgText, { "[RANK NAME]": item.label });
  const iconSlot = '<g id="rankIconSlot"></g>';
  if (!namedSvg.includes(iconSlot)) throw new Error("The shared rank badge is missing its icon slot");
  return namedSvg.replace(iconSlot, getRankIcon(iconId ?? item.iconId));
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

export async function loadBadge(id, iconId) {
  const item = (await loadManifest()).find((badge) => badge.id === id);
  if (!item) return null;

  const template = await fetchText(new URL(item.file, MANIFEST_URL).href);
  return { ...item, svgText: item.iconId ? renderRankBadgeSvg(template, item, iconId) : template };
}

export async function loadOwnBadge(access) {
  const badge = access.rankKey && await loadBadge(access.rankKey, access.titleKey);
  return badge && { ...badge, svgText: renderBadgeSvg(badge.svgText, { "[AGENT NAME]": titled(access) }) };
}

export const loadGatehouseSvg = async () => namespaceSvgIds(await fetchText(GATEHOUSE_URL));

export async function loadBadgeEntries() {
  return Promise.all((await loadManifest()).map(({ id }) => loadBadge(id)));
}
