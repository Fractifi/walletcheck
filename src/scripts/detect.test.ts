// node --test src/scripts/walletcheck/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, normalize } from "./detect.ts";
import {
  base58checkEncode, bech32Encode, cashaddrDecode, cashaddrEncode, convertBits, crc16xmodem, segwitEncode,
} from "./encoding.ts";

const b58check = (version: number[], payload: Uint8Array) => base58checkEncode(new Uint8Array([...version, ...payload]));
const bech32Enc = (hrp: string, words: number[]) => bech32Encode(hrp, words);
const to5 = (b: Uint8Array) => convertBits(Array.from(b), 8, 5, true)!;
const h20 = new Uint8Array(20).map((_, i) => i + 1);

async function found(s: string) {
  const d = await detect(s);
  assert.ok(d.ok, `${s} should be recognised, got ${JSON.stringify(d)}`);
  return d.found;
}
async function rejected(s: string) {
  const d = await detect(s);
  assert.ok(!d.ok, `${s} should not be accepted`);
  return d;
}
const reasonOf = async (s: string) => (await rejected(s) as { reason: string }).reason;
async function outcome(s: string) {
  const d = await detect(s);
  return d.ok ? d.found.chain : "secret" in d ? d.secret : d.reason;
}

test("Bitcoin: every address type, and typos refused", async () => {
  assert.equal((await found("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")).kind, "p2pkh");
  assert.equal((await found("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")).kind, "p2sh");
  assert.equal((await found("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")).kind, "p2wpkh");
  assert.equal((await found("bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3")).kind, "p2wsh");
  assert.equal((await found("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0")).kind, "p2tr");
  assert.equal((await rejected("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb") as { reason: string }).reason, "checksum");
  assert.equal((await rejected("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5") as { reason: string }).reason, "checksum");
});

test("other UTXO coins by version byte and HRP", async () => {
  assert.equal((await found(await b58check([0x30], h20))).chain, "ltc");
  assert.equal((await found(await b58check([0x32], h20))).chain, "ltc");
  assert.equal((await found(segwitEncode("ltc", 0, h20))).kind, "p2wpkh");
  assert.equal((await found(await b58check([0x1e], h20))).chain, "doge");
  assert.equal((await found(await b58check([0x16], h20))).kind, "p2sh");
  assert.equal((await found(await b58check([0x1c, 0xb8], h20))).chain, "zec");
  assert.equal((await found(await b58check([0x1c, 0xbd], h20))).kind, "p2sh");
  assert.equal((await found("bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2")).chain, "bch");
  assert.equal((await found("qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2")).address, "bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2");
  assert.deepEqual((await found("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")).alsoValidOn, ["bch"]);
});

test("account chains", async () => {
  const evm = await found("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed");
  assert.equal(evm.chain, "evm");
  assert.equal(evm.address, "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed");
  assert.equal((await rejected("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD") as { reason: string }).reason, "checksum");
  assert.ok((await found("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed")).note);
  assert.equal((await found("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")).chain, "tron");
  assert.equal((await found("rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh")).chain, "xrp");
  assert.equal((await found("So11111111111111111111111111111111111111112")).chain, "sol");
  assert.equal((await found("GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ")).chain, "xlm");
  assert.equal((await rejected("GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGA") as { reason: string }).reason, "checksum");
  assert.equal((await found("EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N")).chain, "ton");
  assert.equal((await found("5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY")).chain, "tao");
  assert.equal((await found("44AFFq5kSiGBoZ4NMDwYtN18obc8AemS33DBLWs3H7otXft3XjrpDtQGv7SqSsaBYBb98uNbr2VBBEt7f2wfn3RVGQBEP3A")).chain, "xmr");
  assert.equal((await found("0.0.98")).chain, "hbar");
  assert.equal((await found("alice.near")).chain, "near");
  assert.equal((await found("alice::1220" + "ab".repeat(32))).chain, "canton");
  assert.equal((await found(bech32Enc("cro", to5(h20)))).chain, "cro-pos");
  assert.equal((await found("X-" + bech32Enc("avax", to5(h20)))).chain, "avax-xp");
  assert.equal((await found("addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x")).chain, "ada");
  assert.equal((await found("stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw")).kind, "stake");
});

test("64 hex digits: bare is a private key (MetaMask exports it so), with 0x it is Sui and never sent", async () => {
  const key = "1f".repeat(32);
  for (const s of [key, key.toUpperCase(), `"${key}"`, `\u200B${key}\n`])
    assert.deepEqual(await detect(s), { ok: false, secret: "hex64" }, s);
  const f = await found("0x" + key);
  assert.equal(f.chain, "sui");
  assert.ok(f.note);
  assert.equal((await found("0X" + key)).chain, "sui");
});

test("secrets are refused before anything else", async () => {
  const words = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  assert.deepEqual(await detect(words), { ok: false, secret: "seed" });
  assert.deepEqual(await detect("5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ"), { ok: false, secret: "private-key" });
  assert.deepEqual(
    await detect("xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8"),
    { ok: false, secret: "extended-key" });
  assert.deepEqual(
    await detect("xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi"),
    { ok: false, secret: "private-key" });
  assert.deepEqual(await detect("  "), { ok: false, reason: "empty" });
  assert.deepEqual(await detect("hello world"), { ok: false, reason: "unknown" });
});

const ABANDON = [...Array(11).fill("abandon"), "about"];

test("recovery phrases are refused in every common paste shape", async () => {
  const shapes: Record<string, string> = {
    "numbered, one line": ABANDON.map((w, i) => `${i + 1}. ${w}`).join(" "),
    "numbered, one per line": ABANDON.map((w, i) => `${i + 1}) ${w}`).join("\n"),
    "zero-padded numbers": ABANDON.map((w, i) => `${String(i + 1).padStart(2, "0")} ${w}`).join("\n"),
    "comma-separated": ABANDON.join(", "),
    "trailing period": ABANDON.join(" ") + ".",
    "in quotes": `"${ABANDON.join(" ")}"`,
    "11 words": ABANDON.slice(1).join(" "),
    "25 words (Monero, Algorand)": Array(25).fill("abandon").join(" "),
    "Spanish, accents": "ábaco abdomen abeja abierto abogado abono aborto abrazo abrir abuelo abuso acabar",
    "Spanish, decomposed accents": "a\u0301baco abdomen abeja abierto abogado abono aborto abrazo abrir abuelo abuso acabar",
    "a word of 9+ letters": [...ABANDON.slice(1), "accessoire"].join(" "),
    "Japanese, ideographic space":
      ["あいこくしん", "あいさつ", "あいだ", "あおぞら", "あかちゃん", "あきる", "あけがた", "あける", "あこがれる", "あさい", "あさひ", "あしあと"].join("　"),
    "Chinese, one character a word": "的 一 是 在 不 了 有 和 人 这 中 大",
  };
  for (const [shape, s] of Object.entries(shapes)) assert.deepEqual(await detect(s), { ok: false, secret: "seed" }, shape);
  for (const s of [
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed", "alice.near",
  ]) assert.ok((await detect(s)).ok, s);
  assert.equal(await outcome(ABANDON.slice(2).join(" ")), "unknown");
  assert.equal(await outcome(Array(26).fill("abandon").join(" ")), "unknown");
});

test("pastes are cleaned up: invisible characters, quotes, trailing punctuation, payment URIs", async () => {
  const btc = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
  for (const s of [
    `\u200B${btc}\uFEFF`, ` ${btc}\u2060\u200C\u200D `, `"${btc}"`, `'${btc}'`, `\`${btc}\``, `(${btc})`, `[${btc}]`, `<${btc}>`,
    `\u201C${btc}\u201D`, `${btc}.`, `"${btc}",`, `${btc};`, `${btc}:`, `bitcoin:${btc}`, `BITCOIN:${btc}?amount=0.1&label=x`,
  ]) assert.equal(normalize(s), btc, s);
  for (const scheme of ["litecoin:", "dogecoin:", "zcash:", "tron:", "solana:", "xrp:", "xrpl:", "ripple:", "ton://transfer/"])
    assert.equal(normalize(`${scheme}ADDR?amount=1`), "ADDR", scheme);
  assert.equal(normalize("bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2?amount=1"), "bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2");
  assert.equal(normalize("ethereum:pay-0xAbC@1/transfer?address=0xDeF&uint256=1"), "0xAbC");
  assert.equal(normalize("ethereum:0xAbC@137"), "0xAbC");
  assert.equal(normalize("0XAbC"), "0xAbC");

  assert.equal((await found(`  "${btc}".`)).address, btc);
  assert.equal((await found("ethereum:pay-0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed@1/transfer?uint256=1")).address, "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed");
  assert.equal((await found("0X5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).chain, "evm");
  assert.equal((await found("ton://transfer/EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N?amount=1")).chain, "ton");
  assert.equal((await found("solana:So11111111111111111111111111111111111111112?amount=1")).chain, "sol");
  assert.equal((await found("bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2?amount=1")).address, "bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2");
  // A Canton party hint may be a scheme word; "::" keeps it whole.
  assert.equal((await found("ripple::1220" + "ab".repeat(32))).chain, "canton");
  // Secrets are still found behind the same wrappers.
  assert.deepEqual(await detect("bitcoin:5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ"), { ok: false, secret: "private-key" });
  assert.deepEqual(await detect(`\u200B${ABANDON.join(" ")}`), { ok: false, secret: "seed" });
  assert.deepEqual(await detect("\u200B \uFEFF"), { ok: false, reason: "empty" });
});

test("token-aware CashAddr (z, r) is looked up as its q/p form", async () => {
  // CashTokens spec vectors: one 20-byte hash as type 0 (q) and type 2 (z).
  const q = "bitcoincash:qr7fzmep8g7h7ymfxy74lgc0v950j3r2959lhtxxsl";
  const z = "bitcoincash:zr7fzmep8g7h7ymfxy74lgc0v950j3r295z4y4gq0v";
  const hash = cashaddrDecode(z)!.hash;
  assert.equal(cashaddrDecode(z)!.type, 2);
  assert.equal(cashaddrEncode("bitcoincash", 0, hash), q);
  assert.equal(cashaddrDecode(cashaddrEncode("bitcoincash", 0, hash))?.type, 0);
  assert.equal(cashaddrEncode("bitcoincash", 2, hash), z);
  const spec = "bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2";
  assert.equal(cashaddrEncode("bitcoincash", 0, cashaddrDecode(spec)!.hash), spec);

  for (const s of [z, z.slice("bitcoincash:".length), z.toUpperCase()]) {
    const f = await found(s);
    assert.deepEqual([f.address, f.kind, f.label], [q, "p2pkh", "Bitcoin Cash, token-aware CashAddr (z)"], s);
    assert.equal(f.note, "Looked up as its standard q/p form, which holds the same coins.");
  }
  const r = cashaddrEncode("bitcoincash", 3, hash);
  for (const s of [r, r.slice("bitcoincash:".length)]) {
    const f = await found(s);
    assert.deepEqual([f.address, f.kind, f.label], [cashaddrEncode("bitcoincash", 1, hash), "p2sh", "Bitcoin Cash, token-aware CashAddr (r)"], s);
  }
  assert.equal((await found(q)).note, undefined);
  // Types above 3 are not defined; re-encoding one as q/p would look up the wrong thing.
  assert.equal(await reasonOf(cashaddrEncode("bitcoincash", 4, hash)), "unknown");
});

function tonAddress(tag: number, workchain: number): string {
  const b = new Uint8Array(36).fill(7);
  b[0] = tag;
  b[1] = workchain;
  const crc = crc16xmodem(b.slice(0, 34));
  b[34] = crc >> 8;
  b[35] = crc & 0xff;
  return Buffer.from(b).toString("base64url");
}

test("TON user-friendly addresses need the right tag and workchain as well as the CRC", async () => {
  assert.equal((await found(tonAddress(0x11, 0x00))).chain, "ton");
  assert.equal((await found(tonAddress(0x51, 0xff))).chain, "ton");
  // Testnet flag, an unknown tag, workchain 1, and a "5..." string with a valid CRC.
  const bad: [number, number][] = [[0x91, 0x00], [0xd1, 0x00], [0x12, 0x00], [0x11, 0x01], [0xe6, 0x00]];
  for (const [tag, wc] of bad)
    assert.notEqual(await outcome(tonAddress(tag, wc)), "ton", `tag ${tag.toString(16)} workchain ${wc}`);
  assert.ok(tonAddress(0xe6, 0x00).startsWith("5"));
  assert.equal((await found("5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY")).chain, "tao");
});

test("names that need a resolver are called names", async () => {
  for (const s of [
    "vitalik.eth", "Vitalik.ETH", "pay.alice.eth", "bonfida.sol", "brad.crypto", "alice.x", "alice.nft",
    "alice.wallet", "alice.bnb", "alice.arb", "jesse.base", "alice.ton", "my-name.eth.", "u1.eth",
  ]) assert.equal(await reasonOf(s), "name", s);
  for (const s of ["alice.near", "app.alice.near", "alice.tg"]) assert.equal((await found(s)).chain, "near", s);
});

test("EVM: one note for a single-case address, upper or lower", async () => {
  const note = "Single case, so its checksum cannot catch a typo. Check it against your wallet.";
  const lower = await found("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed");
  const upper = await found("0x5AAEB6053F3E94C9B9A09F33669435E7EF1BEAED");
  assert.deepEqual([lower.note, upper.note], [note, note]);
  assert.equal(upper.address, lower.address);
  assert.equal((await found("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).note, undefined);
});

test("more private-key export formats are refused", async () => {
  const solanaJson = JSON.stringify(Array.from({ length: 64 }, (_, i) => (i * 7) % 256));
  assert.deepEqual(await detect(solanaJson), { ok: false, secret: "private-key" });
  // The XRPL documentation's example secp256k1 seed and a Stellar secret-shaped string.
  assert.deepEqual(await detect("snoPBrXtMeMyMHUVTgbuqAfg1SUTb"), { ok: false, secret: "private-key" });
  assert.deepEqual(await detect("S" + "A".repeat(55)), { ok: false, secret: "private-key" });
  const nearSecret = "ed25519:" + "3".repeat(88);
  assert.deepEqual(await detect(nearSecret), { ok: false, secret: "private-key" });
});

test("TON raw addresses need workchain 0 or -1", async () => {
  assert.equal((await detect("0:" + "a".repeat(64))).ok, true);
  assert.equal((await detect("12:" + "a".repeat(64))).ok, false);
});

test("wallet key exports from Sui, Avalanche, Cardano and NEAR are refused; NEAR public keys are not", async () => {
  const b32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const tailOf = (n: number) => Array.from({ length: n }, (_, i) => b32[(i * 7) % 32]).join("");
  for (const s of ["suiprivkey1" + tailOf(56), "PrivateKey-" + "2".repeat(50), "ed25519_sk1" + tailOf(58), "root_xsk1" + tailOf(100)])
    assert.deepEqual(await detect(s), { ok: false, secret: "private-key" }, s.slice(0, 14));
  const padded = "[" + Array.from({ length: 32 }, (_, i) => String(i).padStart(3, "0")).join(",") + "]";
  assert.deepEqual(await detect(padded), { ok: false, secret: "private-key" });
  // secp256k1 on NEAR: a 64-byte public key is not a secret.
  const { base58Decode } = await import("./encoding.ts");
  const pub64 = "secp256k1:" + "5".repeat(87);
  assert.equal(base58Decode(pub64.slice(10))?.length, 64);
  assert.notEqual((await detect(pub64) as { secret?: string }).secret, "private-key");
});

test("Hedera DER and Aptos private-key exports are refused", async () => {
  const k = "ab".repeat(32);
  for (const s of ["302e020100300506032b657004220420" + k, "0x3030020100300706052b8104000a04220420" + k, "ed25519-priv-0x" + k])
    assert.deepEqual(await detect(s), { ok: false, secret: "private-key" }, s.slice(0, 20));
});

test("a NEAR account ID is at most 64 characters", async () => {
  assert.equal((await found("a".repeat(59) + ".near")).chain, "near");
  const long = await detect("a".repeat(60) + ".near");
  assert.ok(!long.ok || long.found.chain !== "near");
});

const b58 = (bytes: number[]) => {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = bytes.reduce((acc, b) => acc * 256n + BigInt(b), 0n), out = "";
  while (n > 0n) { out = A[Number(n % 58n)] + out; n /= 58n; }
  return "1".repeat(bytes.findIndex((b) => b !== 0) === -1 ? bytes.length : bytes.findIndex((b) => b !== 0)) + out;
};

test("NEAR names follow nearcore: a - or _ only joins two letters or digits", async () => {
  for (const bad of ["-a.near", "a-.near", "a--b.near", "a_-b.near", "_.near"]) {
    const d = await detect(bad);
    assert.ok(!d.ok || d.found.chain !== "near", bad);
  }
  for (const ok of ["a_b-c.near", "app.alice.near", "alice.tg"]) assert.equal((await found(ok)).chain, "near", ok);
});

test("NEAR 0s and 0u account IDs are recognized, and warn that they carry no checksum", async () => {
  const s = await found("0s" + "ab".repeat(20));
  assert.deepEqual([s.chain, s.kind], ["near", "deterministic"]);
  assert.match(s.note ?? "", /no checksum/);
  const U = "0uvjkhh8nsdtth98wq1k8hka97gw9e0yvga4a4th3vj0jqwa91y4yg";
  assert.deepEqual([(await found(U)).chain, (await found(U)).kind], ["near", "universal"]);
  assert.match((await found(U)).note ?? "", /no checksum/);
  for (const bad of [U.slice(0, -1) + "u", U.slice(0, 10) + "i" + U.slice(11)]) {
    const d = await detect(bad);
    assert.ok(!d.ok || d.found.chain !== "near", bad);
  }
});

test("an ML-DSA-65 secret key in NEAR's format is refused; its public key is not a secret", async () => {
  const bytes = (n: number) => Array.from({ length: n }, (_, i) => (i * 7 + 1) % 256);
  for (const n of [32, 4032]) assert.deepEqual(await detect("ml-dsa-65:" + b58(bytes(n))), { ok: false, secret: "private-key" }, String(n));
  const pub = await detect("ml-dsa-65:" + b58(bytes(1952)));
  assert.ok(!("secret" in pub), "a 1952-byte public key");
});

test("NEAR names under the other top-level accounts are NEAR; name-service names are not", async () => {
  for (const s of ["alice.sweat", "relay.aurora", "a1.kaiching", "toly_sol.near", "alice.tg"]) assert.equal((await found(s)).chain, "near", s);
  for (const s of ["vitalik.eth", "alice.sol", "example.com"]) assert.notEqual((await detect(s)).ok && (await found(s)).chain, "near", s);
});

test("a Solana address off the Ed25519 curve is a program's, with no key", async () => {
  // A real USDC token account (a program-derived address) and the wallet that owns it.
  assert.equal((await found("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM")).kind, "account");
  const kinds = new Set<string>();
  for (const a of ["3hNzYSQs2ziFhnXYzxNqQ1HGnW8pQs9Gf4KfoRErfw9i", "4YQqQKiuxVBye2MdTCZ8GtSvQXeayMbC6Weepyrgg7DG", "6nUbGcdHakpNsC79v1WxxBbHFMZi9AbXhHVt5gLGrvGF", "7CV691nhjbtc8BztGLLeX8K2UAjdE13UquQPyAScHnVZ", "8quffCmdTpsaLW7KqFixAtnqtkHxxBrHCHfushU3TWst", "9bZucpaB5cSFHD5DSTsvZftUqqP1KgC8SGQkVDu42BBe", "AnrA8DdaoTFhBh7j52usZuKHAw7KKsXdxGKKiEFp16jN", "D5XHm8T89quTkJoBettPe5qGH2hbQdAj77tScAjG8mg8", "DGb4xJ2FDUJMZkUr8uMsnqCCY9uWXAAF8TPfwtNXGn37", "DdVpf8wFcoSD6nMXPvSpqMTzQK2fXwarrFvJR7i9tg4g", "DkUCtL5y1yCbZVGJ2FTxiUpVyqpBkGsFyouXXjQU7AcJ", "E8wAHHZzx7yVUt93NgZYTbmMwKKRKRJ2jztfXrUpMVyh", "EHBT2yZEHyxnS9KkEg3dg99WXrRkoW7o6p8kwQSJBkjc", "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B"])
    kinds.add((await found(a)).kind);
  assert.ok(kinds.has("program"), "the token account that is a program-derived address");
  // No checksum: a typo in a wallet address lands here about half the time, so the line says so before Check.
  for (const a of ["3hNzYSQs2ziFhnXYzxNqQ1HGnW8pQs9Gf4KfoRErfw9i", "4YQqQKiuxVBye2MdTCZ8GtSvQXeayMbC6Weepyrgg7DG", "6nUbGcdHakpNsC79v1WxxBbHFMZi9AbXhHVt5gLGrvGF"]) {
    const f = await found(a);
    if (f.kind === "program") assert.match(f.note ?? "", /no checksum/, a);
  }
});
