import { readFileSync } from "node:fs";
import { SourceTextModule } from "node:vm";

const modules = new Map();
function load(path, referrer) {
  const url = new URL(path, referrer?.identifier ?? import.meta.url);
  if (!modules.has(url.href)) modules.set(url.href, new SourceTextModule(readFileSync(url, "utf8"), { identifier: url.href }));
  return modules.get(url.href);
}

await load("../src/app.js").link(load);
const root = new URL("../", import.meta.url).href;
const used = [...modules.keys()].map((url) => url.replace(root, "./")).filter((path) => path !== "./src/app.js");
const listed = new Set([...readFileSync(new URL("../index.html", import.meta.url), "utf8").matchAll(/modulepreload" href="([^"]+)"/g)].map(([, path]) => path));
const wrong = [...used.filter((path) => !listed.has(path)).map((path) => `add ${path}`), ...[...listed].filter((path) => !used.includes(path)).map((path) => `remove ${path}`)];
if (wrong.length) throw new Error(`Correct the modulepreload list in index.html: ${wrong.join(", ")}.`);
for (const entry of ["../src/ui/editor.js", "../src/ui/signal-worker.js", "../supabase/functions/discord-notify/messages.js"]) await load(entry).link(load);
console.log(`Checked syntax and imports in ${modules.size} Terminal and Discord modules.`);
