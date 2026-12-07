import { cpSync, rmSync, mkdirSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const DIST = new URL("dist/", ROOT);

const ASSETS = ["index.html", "settings.html", "css", "js", "data", "logo.svg", "logo.jpg"];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

let copied = 0;
for (const asset of ASSETS) {
  const src = new URL(asset, ROOT);
  if (!existsSync(src)) {
    console.warn(`пропуск: ${asset} не найден`);
    continue;
  }
  cpSync(src, new URL(asset, DIST), { recursive: true, dereference: true });
  copied++;
}

console.log(`build: скопировано ${copied} из ${ASSETS.length} в dist/`);
