import { readFileSync } from "node:fs";
import { SourceTextModule } from "node:vm";

const modules = new Map();
function load(path, referrer) {
  const url = new URL(path, referrer?.identifier ?? import.meta.url);
  if (!modules.has(url.href)) modules.set(url.href, new SourceTextModule(readFileSync(url, "utf8"), { identifier: url.href }));
  return modules.get(url.href);
}

for (const entry of ["../src/app.js", "../src/ui/editor.js", "../src/ui/signal-worker.js", "../supabase/functions/discord-notify/messages.js"]) await load(entry).link(load);
console.log(`Checked syntax and imports in ${modules.size} Terminal and Discord modules.`);
