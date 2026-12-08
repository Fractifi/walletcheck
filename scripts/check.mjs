// Post-build checks on dist/: the things a browser hides and the privacy promise depends on.
//   npm run check   (builds first)
// Exit 1 on any failure.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { CARDS } from "../src/lib/cards.ts";

const fails = [];
const bad = (m) => fails.push(m);
const html = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
const visible = html
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<script[\s\S]*?<\/script>/g, " ")
  .replace(/<style[\s\S]*?<\/style>/g, " ")
  .replace(/<[^>]+>/g, " ");

// One h1, a title, a description Google will not cut, an absolute canonical.
const h1 = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
if (h1.length !== 1) bad(`expected 1 <h1>, found ${h1.length}`);
const desc = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
if (!desc || desc.length > 165) bad(`meta description missing or ${desc.length} chars (Google cuts near 160)`);
// Quoted people are not ours: the page says so where it quotes them and in the footer.
if ((html.match(/affiliated with Greywick Digital/g) ?? []).length < 3) bad("the page must say, where it quotes them and in the footer, that quoted people are not affiliated with Greywick Digital");
if (!/<link rel="canonical" href="https:\/\/pubkeycheck\.greywick\.digital\/"/.test(html)) bad("canonical is not https://pubkeycheck.greywick.digital/");

// The share card: its alt is its text and has to carry the h1; platforms want 1200x630.
const alt = /<meta property="og:image:alt" content="([^"]*)"/.exec(html)?.[1] ?? "";
if (h1[0] && !alt.toLowerCase().includes(h1[0].replace(/[.?]$/, "").toLowerCase())) bad(`og:image:alt does not carry the h1\n  h1:  ${h1[0]}\n  alt: ${alt}`);
const png = readFileSync(new URL("../public/assets/og.png", import.meta.url));
if (png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) bad("public/assets/og.png must be 1200x630");

// No em dashes in visible copy (Greywick Digital voice rules).
if (visible.includes("—")) bad("em dash in visible copy: use a comma, colon or parentheses");
// The result card's words live in the scripts, not the HTML.
for (const f of ["src/scripts/verdict.ts", "src/scripts/checks.ts", "src/scripts/detect.ts", "src/scripts/main.ts", "src/lib/coins.ts", "src/lib/cards.ts"])
  if (readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("—")) bad(`em dash in ${f}: use a comma, colon or parentheses`);

// The privacy promise, on every built page (the home page and each result card's page): no tracker,
// no third-party script, no inline script the CSP would block.
// The example result: its own canonical, one h1, and no lookup. Its scripts must not name an explorer.
const demo = readFileSync(new URL("../dist/demo.html", import.meta.url), "utf8");
if (!/<link rel="canonical" href="https:\/\/pubkeycheck\.greywick\.digital\/demo"/.test(demo)) bad("demo canonical is not https://pubkeycheck.greywick.digital/demo");
if ((demo.match(/<h1[\s>]/g) ?? []).length !== 1) bad("demo must have one <h1>");
// Follow each script's imports: the checker can sit in a chunk the page's own script imports.
const loaded = new Map();
const load = (p) => {
  if (loaded.has(p)) return;
  const js = readFileSync(new URL(`../dist${p}`, import.meta.url), "utf8");
  loaded.set(p, js);
  for (const m of js.matchAll(/(?:import|from)\s*\(?\s*["']\.\/([^"']+\.js)["']/g)) load(`/_astro/${m[1]}`);
};
for (const m of demo.matchAll(/<script[^>]*\ssrc="(\/_astro\/[^"]+)"/g)) load(m[1]);
for (const [p, js] of loaded)
  if (/mempool\.space|publicnode\.com|haskoin|fastnear/.test(js)) bad(`demo loads ${p}, which names an explorer: the example must make no lookup`);
// The Canton proof of concept's own page: its own canonical, one h1.
const pq = readFileSync(new URL("../dist/canton-pq.html", import.meta.url), "utf8");
if (!/<link rel="canonical" href="https:\/\/pubkeycheck\.greywick\.digital\/canton-pq"/.test(pq)) bad("canton-pq canonical is not https://pubkeycheck.greywick.digital/canton-pq");
if ((pq.match(/<h1[\s>]/g) ?? []).length !== 1) bad("canton-pq must have one <h1>");
const pages = [["index.html", html], ["demo.html", demo], ["canton-pq.html", pq], ...CARDS.map((c) => [`r/${c.slug}.html`, existsSync(new URL(`../dist/r/${c.slug}.html`, import.meta.url)) ? readFileSync(new URL(`../dist/r/${c.slug}.html`, import.meta.url), "utf8") : ""])];
for (const [name, html] of pages) {
// Greywick Digital voice: no em dashes in any page's visible copy, and a description Google will not cut.
if (html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").includes("\u2014")) bad(`em dash in the visible copy of ${name}`);
const d = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
if (html && (!d || d.length > 165)) bad(`${name}: meta description missing or ${d.length} chars`);
for (const needle of ["googletagmanager", "google-analytics.com", "gtag(", "reb2b", "plausible.io", "posthog", "cdn.segment.com", "hotjar"])
  if (html.toLowerCase().includes(needle)) bad(`tracker string in ${name}: ${needle}`);
// Vercel's stock component sends the whole URL, and a shared link carries the address after the #.
if (html.includes("<vercel-analytics")) bad(`Vercel's stock analytics component in ${name}: it sends the # part; start analytics with src/scripts/analytics.ts`);
for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
  const attrs = m[1];
  const src = /\ssrc="([^"]+)"/.exec(attrs)?.[1];
  if (src && !src.startsWith("/")) bad(`script from another site in ${name}: ${src}`);
  if (!src && !/type="application\/ld\+json"/.test(attrs) && m[2].trim()) bad(`inline script in ${name} (blocked by script-src 'self'): ${m[2].trim().slice(0, 60)}`);
}
for (const m of html.matchAll(/<link[^>]+href="(https?:[^"]+)"/g))
  if (!m[1].startsWith("https://pubkeycheck.greywick.digital/")) bad(`link to another site's resource in ${name}: ${m[1]}`);
}

// "A curve the warning did not name" read as clearing Ed25519 and P-256. News coverage of the 2 December
// NSA advisory says it flags EdDSA and curves other than P-384 and P-521: no page or script says it.
for (const f of [...pages.map(([n]) => n), ...readdirSync(new URL("../dist/_astro/", import.meta.url)).filter((n) => n.endsWith(".js")).map((n) => `_astro/${n}`)]) {
  const p = new URL(`../dist/${f}`, import.meta.url);
  if (existsSync(p) && /did not name/i.test(readFileSync(p, "utf8"))) bad(`${f} says the warning "did not name" a curve, which reads as clearing it`);
}

// Every local asset each page references exists.
for (const [, html] of pages)
for (const m of html.matchAll(/(?:href|src)="(\/(?:assets|_astro)\/[^"?]+)/g)) {
  const p = m[1].startsWith("/_astro/") ? new URL(`../dist${m[1]}`, import.meta.url) : new URL(`../public${m[1]}`, import.meta.url);
  if (!existsSync(p)) bad(`references ${m[1]}, which does not exist`);
}

// Result cards: a page per card, kept out of search, pointing at its own existing image.
if (/<meta name="robots"/.test(html)) bad("the home page must not carry a robots meta");
for (const c of CARDS) {
  const f = new URL(`../dist/r/${c.slug}.html`, import.meta.url);
  if (!existsSync(f)) { bad(`no page for result card ${c.slug}`); continue; }
  const page = readFileSync(f, "utf8");
  if (!/<meta name="robots" content="noindex"/.test(page)) bad(`r/${c.slug} is not noindex`);
  if (!page.includes(`<meta property="og:image" content="https://pubkeycheck.greywick.digital/assets/cards/${c.slug}.png`)) bad(`r/${c.slug} does not use its card image`);
  if (!page.includes(`<meta property="og:url" content="https://pubkeycheck.greywick.digital/r/${c.slug}"`)) bad(`r/${c.slug} og:url is not its own`);
  if (!page.includes(`<link rel="canonical" href="https://pubkeycheck.greywick.digital/r/${c.slug}"`)) bad(`r/${c.slug} canonical is not itself (noindex plus a canonical to / mixes signals)`);
  if (!existsSync(new URL(`../public/assets/cards/${c.slug}.png`, import.meta.url))) bad(`public/assets/cards/${c.slug}.png is missing: node scripts/cards.mjs`);
}

for (const f of fails) console.log(`FAIL  ${f}`);
console.log(fails.length ? `\n${fails.length} failure(s).` : "All checks passed.");
process.exit(fails.length ? 1 : 0);
