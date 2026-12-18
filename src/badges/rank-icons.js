const RANK_ICONS = {
  ASSISTANT_CHIEF: { stars: [[0, -27], [-31, 27], [31, 27]], size: 27 },
  CAPTAIN: { bars: [-37, 9] },
  CHIEF: { stars: [[-31, -27], [31, -27], [-31, 27], [31, 27]], size: 27 },
  DEPUTY_CHIEF: { stars: [[-44, 0], [44, 0]] },
  DETECTIVE: { chevrons: [-35, -9] },
  LIEUTENANT: { bars: [-14] },
  "ncpd-command": { stars: [[-44, 0], [44, 0]] },
  "ncpd-netsec": { stars: [[0, 0]] },
  SERGEANT: { chevrons: [-48, -22, 4] }
};

const chevron = (y) => `<path d="M-58 ${y + 28}L0 ${y}L58 ${y + 28}V${y + 44}L0 ${y + 16}L-58 ${y + 44}Z"/>`;
const point = ([x, y], r, a) => `${(x + r * Math.sin(a)).toFixed(1)} ${(y - r * Math.cos(a)).toFixed(1)}`;
const star = (at, r = 40) => `<path d="M${Array.from({ length: 10 }, (_, i) => point(at, i % 2 ? r * 0.4 : r, Math.PI * i / 5)).join("L")}Z"/>`;
const bar = (x) => `<path d="M${x} -38L${x + 6} -44H${x + 28}V38L${x + 22} 44H${x}Z"/>`;

export function getRankIcon(iconId, fallback) {
  const icon = Object.hasOwn(RANK_ICONS, iconId) ? RANK_ICONS[iconId] : RANK_ICONS[fallback];
  if (!icon) throw new Error(`No rank icon is configured for ${iconId}`);
  return [...(icon.chevrons ?? []).map(chevron), ...(icon.bars ?? []).map(bar), ...(icon.stars ?? []).map((at) => star(at, icon.size))].join("");
}
