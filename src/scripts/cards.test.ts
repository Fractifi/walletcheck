// node --test src/scripts/*.test.ts
// Result cards: every result that can be shared has its card, page and image; the card says what
// the result card says, in the same color; and nothing about the address goes into one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verdictFor } from "./verdict.ts";
import { modeFor, type Observation } from "./checks.ts";
import type { Detected, ChainId } from "./detect.ts";
import { CARDS, cardFor, PLAIN } from "../lib/cards.ts";
import { cardHash, fileHash } from "../lib/card-hash.ts";

const obs = (o: Partial<Observation>): Observation => ({ sent: null, notes: [], source: "test", ...o });
const CHAINS: ChainId[] = ["btc", "ltc", "doge", "bch", "zec", "evm", "tron", "xrp", "sol", "xlm", "near", "sui", "ton", "ada", "hbar", "tao", "xmr", "canton", "avax-xp", "cro-pos"];
// The address kinds detect.ts gives each chain (the kind decides by-design results).
const SEGWIT = ["p2pkh", "p2sh", "p2wpkh", "p2wsh", "p2tr"];
const KINDS: Partial<Record<ChainId, string[]>> = { btc: SEGWIT, ltc: [...SEGWIT, "mweb"], doge: ["p2pkh", "p2sh"], bch: ["p2pkh", "p2sh"], zec: ["p2pkh", "p2sh"] };
const OBS = [undefined, obs({ sent: true }), obs({ sent: true, holds: false }), obs({ sent: false }), obs({ sent: false, unused: true }),
  obs({ sent: true, curve: "secp256k1" }), obs({ sent: true, curve: "Ed25519" }), obs({ sent: false, curve: "Ed25519" }),
  obs({ sent: true, curve: "ML-DSA-65" })];

test("every result the page can share has a card, in the result card's color", () => {
  let seen = 0;
  const used = new Set<string>();
  for (const chain of CHAINS) for (const kind of KINDS[chain] ?? ["account"]) for (const o of OBS) {
    const d: Detected = { chain, kind, label: chain, address: "x" };
    if (o && modeFor(d) !== "lookup") continue;
    // Only the XRP Ledger, Hedera and NEAR lookups report a curve (checks.ts); only NEAR reports ML-DSA-65.
    if (o?.curve && !["xrp", "hbar", "near"].includes(chain)) continue;
    if (o?.curve === "ML-DSA-65" && chain !== "near") continue;
    const v = verdictFor(d, o);
    if (!PLAIN.test(v.flag)) continue;
    const c = cardFor(chain, v.flag);
    assert.ok(c, `no card for ${chain} ${kind} "${v.flag}"`);
    assert.equal(c.tone, v.tone, `${c.slug} color`);
    assert.ok(v.flag.startsWith(c.flag), `${c.slug}: card "${c.flag}", result "${v.flag}"`);
    seen++;
    used.add(c.slug);
  }
  assert.ok(seen > 30, String(seen));
  assert.deepEqual(CARDS.map((c) => c.slug).filter((s) => !used.has(s)), [], "cards no result reaches");
});

test("one label per color on cards too", () => {
  const tones = new Map<string, Set<string>>();
  for (const c of CARDS) tones.set(c.flag, (tones.get(c.flag) ?? new Set()).add(c.tone));
  for (const [flag, t] of tones) assert.equal(t.size, 1, flag);
});

test("a non-named curve that sent says 'Key public' in blue, not 'Exposed'", () => {
  const v = verdictFor({ chain: "ton", kind: "account", label: "TON", address: "x" }, obs({ sent: true }));
  assert.deepEqual([v.flag, v.tone], ["Key public", "info"]);
});

test("each card has its image, 1200x630, and no card text is shaped like an address", () => {
  for (const c of CARDS) {
    const png = readFileSync(new URL(`../../public/assets/cards/${c.slug}.png`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630], c.slug);
    assert.doesNotMatch(`${c.who} ${c.what} ${c.sub} ${c.post}`, /[0-9a-zA-Z]{20,}/, c.slug);
  }
});

test("results with nothing plain to say have no card", () => {
  for (const flag of ["Not sure yet", "Smart wallet", "Contract", "No key", "No account", "Not public", "Shielded", "One question"])
    assert.equal(cardFor("evm", flag), undefined, flag);
  assert.equal(cardFor("sol", "Not exposed"), undefined);
});

test("every image is the one rendered from its card's current text and template (node scripts/cards.mjs)", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../public/assets/cards/manifest.json", import.meta.url), "utf8"));
  const png = (slug: string) => fileHash(new URL(`../../public/assets/cards/${slug}.png`, import.meta.url).pathname);
  assert.deepEqual(manifest, Object.fromEntries(CARDS.map((c) => [c.slug, { text: cardHash(c), png: png(c.slug) }])));
});

test("a card says what one check covers: an address on UTXO chains, nothing for an empty one", () => {
  assert.equal(cardFor("btc", "Not exposed")?.who, "My Bitcoin address:");
  assert.match(cardFor("btc", "Not exposed")?.sub ?? "", /One address checked/);
  assert.equal(cardFor("evm", "Not exposed")?.who, "My Ethereum wallet:");
  assert.equal(cardFor("btc", "Exposed, empty"), undefined);
  assert.equal(cardFor("ton", "Key public, empty"), undefined);
  assert.equal(cardFor("hbar", "Public, curve unknown"), undefined);
});
