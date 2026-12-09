import { clipText } from "../../../src/rules/format.js";

export const DISCORD_EMBED_COLOR = 0x00dbe8;
export const FIELDS_PER_EMBED = 15;
const MAX_MESSAGE_SIZE = 6000;
const MAX_MESSAGE_EMBEDS = 10;

export const escapeDiscordText = (value, maxLength = 120) => clipText(String(value ?? "").replace(/@/g, "＠").replace(/[\\`*_{}\[\]()<>#+\-.!|~]/g, "\\$&").replace(/[\r\n\t]+/g, " ").trim(), Math.max(1, maxLength));
export const continuedTitle = (title) => `${title} // CONTINUED`;

const embedSize = ({ title = "", description = "", fields = [] }) => fields.reduce((size, { name, value }) => size + name.length + value.length, title.length + description.length);

export function chunkFieldEmbeds({ title, description, fields }) {
  const embeds = [];
  for (const field of fields) {
    const last = embeds.at(-1);
    if (last && last.fields.length < FIELDS_PER_EMBED && embedSize(last) + embedSize({ fields: [field] }) <= MAX_MESSAGE_SIZE) last.fields.push(field);
    else embeds.push({ title: last ? continuedTitle(title) : title, description: last ? undefined : description, color: DISCORD_EMBED_COLOR, fields: [field] });
  }
  return embeds;
}

function packMessages(embeds) {
  const messages = [];
  for (const embed of embeds) {
    const last = messages.at(-1);
    const size = embedSize(embed);
    if (!last || last.embeds.length === MAX_MESSAGE_EMBEDS || last.size + size > MAX_MESSAGE_SIZE) messages.push({ size: 0, embeds: [] });
    messages.at(-1).size += size;
    messages.at(-1).embeds.push(embed);
  }
  return messages;
}

export async function postDiscordEmbeds(webhookUrl, embeds) {
  let sent = true;
  for (const message of packMessages(embeds)) {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embeds: message.embeds, allowed_mentions: { parse: [] } })
    });
    if (!response.ok) console.error("Discord webhook rejected a notification", response.status);
    sent &&= response.ok;
  }
  return sent;
}
