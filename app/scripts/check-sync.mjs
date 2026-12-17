import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, "..");
const repoRoot = resolve(appRoot, "..");

const pairs = [
  {
    name: "messages.json",
    source: resolve(repoRoot, "src/rib/messages.json"),
    copy: resolve(appRoot, "src/data/messages.json"),
  },
  {
    name: "mock_responses.json",
    source: resolve(repoRoot, "docs/mock_responses.json"),
    copy: resolve(appRoot, "src/data/mock_responses.json"),
  },
];

let hasDrift = false;

for (const pair of pairs) {
  if (!existsSync(pair.source)) {
    console.warn(`[check-sync] WARN: Source not found: ${pair.source}`);
    hasDrift = true;
    continue;
  }
  if (!existsSync(pair.copy)) {
    console.error(`[check-sync] ERROR: Local copy missing: ${pair.copy}`);
    hasDrift = true;
    continue;
  }
  const sourceContent = readFileSync(pair.source, "utf8");
  const copyContent = readFileSync(pair.copy, "utf8");
  if (sourceContent !== copyContent) {
    console.error(
      `[check-sync] DRIFT: ${pair.name} differs between ${pair.source} and ${pair.copy}`
    );
    hasDrift = true;
  } else {
    console.log(`[check-sync] OK: ${pair.name} is in sync.`);
  }
}

if (hasDrift) {
  process.exit(1);
}
