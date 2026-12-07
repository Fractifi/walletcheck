// node --test src/scripts/walletcheck/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect } from "./detect.ts";
import { base58checkEncode, bech32Encode, convertBits, segwitEncode } from "./encoding.ts";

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

test("64 hex digits is never sent anywhere, it may be a private key", async () => {
  const f = await found("0x" + "1f".repeat(32));
  assert.equal(f.chain, "sui");
  assert.ok(f.note);
  assert.equal((await found("1f".repeat(32))).chain, "near");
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
