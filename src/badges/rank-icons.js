const RANK_ICONS = {
  agent: { chevrons: [-35, -9] },
  "probationary-agent": { chevrons: [-22] },
  "section-chief": { bars: [-37, 9] },
  "senior-agent": { chevrons: [-48, -22, 4] },
  supervisor: { bars: [-14] }
};

const chevron = (y) => `<path d="M-58 ${y + 28}L0 ${y}L58 ${y + 28}V${y + 44}L0 ${y + 16}L-58 ${y + 44}Z"/>`;
const bar = (x) => `<path d="M${x} -38L${x + 6} -44H${x + 28}V38L${x + 22} 44H${x}Z"/>`;

export function getRankIcon(iconId) {
  const icon = RANK_ICONS[iconId];
  if (!icon) throw new Error(`No rank icon is configured for ${iconId}`);
  return [...(icon.chevrons ?? []).map(chevron), ...(icon.bars ?? []).map(bar)].join("");
}
