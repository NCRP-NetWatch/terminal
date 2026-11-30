import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const excluded = /(^|[\\/])(\.git|node_modules|scripts)([\\/]|$)/;
const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".js") && !excluded.test(file)).map((file) => join(root, file)).sort();

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}

if (!process.exitCode) console.log(`Syntax checked ${files.length} JavaScript files.`);
