// Renders public/assets/cards/<slug>.png for every card in src/lib/cards.ts, from scripts/card.html,
// with headless Chrome. Run it when the cards change; commit the images. CHROME= overrides the path.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CARDS, cardText } from "../src/lib/cards.ts";
import { cardHash, fileHash } from "../src/lib/card-hash.ts";

const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = fileURLToPath(new URL("../public/assets/cards/", import.meta.url));
const page = new URL("card.html", import.meta.url).href;
const keep = new Set([...CARDS.map((c) => `${c.slug}.png`), "manifest.json"]);
for (const f of readdirSync(out)) if (!keep.has(f)) unlinkSync(join(out, f));
for (const c of CARDS) {
  const profile = mkdtempSync(join(tmpdir(), "card-"));
  const png = join(out, `${c.slug}.png`);
  rmSync(png, { force: true });
  try {
    const text = cardText(c);
    execFileSync(chrome, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1200,630",
      `--user-data-dir=${profile}`, `--screenshot=${join(out, `${c.slug}.png`)}`, `${page}#${encodeURIComponent(JSON.stringify(text))}`], { stdio: "ignore" });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  if (!existsSync(png)) throw new Error(`${chrome} wrote no image for ${c.slug}`);
  console.log(c.slug);
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(Object.fromEntries(CARDS.map((c) => [c.slug, { text: cardHash(c), png: fileHash(join(out, `${c.slug}.png`)) }])), null, 1) + "\n");
