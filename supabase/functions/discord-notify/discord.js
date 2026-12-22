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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function retryDelay(response) {
  const body = await response.json().catch(() => null);
  const seconds = Math.max(Number(response.headers.get("Retry-After")) || 0, Number(body?.retry_after) || 0);
  return Math.ceil((seconds || 1) * 1000);
}

export async function checkWebhook(webhook) {
  const response = await fetch(webhook, { method: "GET", redirect: "error", signal: AbortSignal.timeout(5000) });
  await response.body?.cancel();
  return response.status;
}

export async function postDiscordEmbeds(webhook, embeds, deadline = Date.now() + 45000, wait = sleep) {
  const url = new URL(webhook);
  url.searchParams.set("wait", "true");
  const messages = packMessages(embeds);
  let sent = 0;
  for (const message of messages) {
    const body = JSON.stringify({ embeds: message.embeds, allowed_mentions: { parse: [] } });
    for (let attempt = 0; ; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining < 1) return { sent, messages: messages.length, status: 408 };
      const response = await fetch(url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(Math.min(remaining, 10000)),
        headers: { "Content-Type": "application/json" }, body
      });
      if (response.status === 429 && attempt < 3) {
        const delay = await retryDelay(response);
        if (Date.now() + delay >= deadline) return { sent, messages: messages.length, status: 429 };
        await wait(delay);
        continue;
      }
      await response.body?.cancel();
      if (!response.ok) return { sent, messages: messages.length, status: response.status };
      sent++;
      break;
    }
  }
  return { sent, messages: messages.length };
}
