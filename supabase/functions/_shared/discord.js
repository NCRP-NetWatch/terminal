export const DISCORD_EMBED_COLOR = 0x00dbe8;
export const FIELDS_PER_EMBED = 15;

export function escapeDiscordText(value, maxLength = 120, useEllipsis = false) {
  const clean = String(value ?? "")
    .replace(/@/g, "＠")
    .replace(/[\\`*_{}\[\]()<>#+\-.!|~]/g, "\\$&")
    .replace(/[\r\n\t]+/g, " ")
    .trim();

  if (!useEllipsis || clean.length <= maxLength) return clean.slice(0, maxLength);
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export const continuedTitle = (title) => `${title} // CONTINUED`;

export function chunkFieldEmbeds({ title, description, fields }) {
  const embeds = [];
  for (let start = 0; start < fields.length; start += FIELDS_PER_EMBED) {
    embeds.push({
      title: start === 0 ? title : continuedTitle(title),
      description: start === 0 ? description : undefined,
      color: DISCORD_EMBED_COLOR,
      fields: fields.slice(start, start + FIELDS_PER_EMBED)
    });
  }
  return embeds;
}

export async function postDiscordEmbeds(webhookUrl, embeds) {
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds, allowed_mentions: { parse: [] } })
  });
  if (!response.ok) console.error("Discord webhook rejected a notification", response.status);
  return response.ok;
}
