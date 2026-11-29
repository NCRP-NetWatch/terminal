const RANK_ICONS = {
  agent: { chevrons: [-22, -38] },
  "probationary-agent": { chevrons: [-30] },
  "section-chief": { bars: [[-27, 20], [7, 20]] },
  "senior-agent": { chevrons: [-14, -30, -46] },
  supervisor: { bars: [[-12, 24]] }
};

const chevron = (y, accent) =>
  `<path d="M -35,${y + 20} L 0,${y} L 35,${y + 20}" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
const bar = ([x, width], accent) =>
  `<rect x="${x}" y="-58" width="${width}" height="76" rx="2" fill="#020b12" stroke="${accent}" stroke-width="3"/>`;

export function getRankIcon(iconId, accent = "#00f2fe") {
  const icon = RANK_ICONS[iconId];
  if (!icon) throw new Error(`No rank icon is configured for ${iconId}`);
  return [...(icon.chevrons ?? []).map((y) => chevron(y, accent)), ...(icon.bars ?? []).map((spec) => bar(spec, accent))].join("");
}
