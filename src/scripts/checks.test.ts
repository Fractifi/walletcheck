// node --test src/scripts/*.test.ts
// The decision rules with the network stubbed per host. Each case is a way a lookup could
// show a green "not exposed" it has not earned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup, EVM_CHAINS } from "./checks.ts";
import type { Detected } from "./detect.ts";
import { base58checkEncode, XRP_ALPHABET } from "./encoding.ts";
import { createHash } from "node:crypto";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
type Handler = (u: URL, body: any) => Response;
const seenUrls: string[] = [];

function stub(handlers: Record<string, Handler>) {
  seenUrls.length = 0;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    seenUrls.push(u.href);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const h = handlers[u.host] ?? (u.host.endsWith("publicnode.com") ? handlers["*.publicnode.com"] : undefined);
    assert.ok(h, `unexpected host ${u.host}`);
    return h(u, body);
  }) as typeof fetch;
}

// ---------------------------------------------------------------- EVM

const ADDR = "0x1111111111111111111111111111111111111111";
const evm: Detected = { chain: "evm", kind: "account", label: "EVM", address: ADDR };
const chainOf = (u: URL) => EVM_CHAINS.find((c) => c.host === u.host)!;
const rpc = (nonce: string, code = "0x") => (u: URL) =>
  json([{ id: 1, result: "0x" + chainOf(u).id.toString(16) }, { id: 2, result: nonce }, { id: 3, result: code }]);
const core = (role: string, n = 0): Handler => (_u, b) => json(b.type === "userRole" ? { role } : { nRequestsUsed: n });

test("a key that only traded on Hyperliquid is exposed", async () => {
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": core("user", 7) });
  const o = await lookup(evm);
  assert.equal(o.sent, true);
  assert.match(o.notes.join(" "), /Hyperliquid's exchange/);
});

test("tokens received on Hyperliquid do not count as exposure", async () => {
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": core("user", 0) });
  assert.equal((await lookup(evm)).sent, false);
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": core("missing") });
  const o = await lookup(evm);
  assert.equal(o.sent, false);
  // NEAR Intents is on the card for a lookup or an answer (verdict.ts leaks()); the note names the NEAR account.
  assert.match(o.notes.join(" "), /a NEAR account at this same 0x address/, "sending on NEAR with the same key reveals it too");
});

test("a source that did not answer turns 'not exposed' into 'not sure'", async () => {
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": () => new Response("", { status: 503 }) });
  assert.equal((await lookup(evm)).sent, null);
  stub({
    "*.publicnode.com": (u) => (u.host === "ethereum-rpc.publicnode.com" ? new Response("", { status: 429 }) : rpc("0x0")(u)),
    "api.hyperliquid.xyz": core("missing"),
  });
  const o = await lookup(evm);
  assert.equal(o.sent, null);
  assert.match(o.notes.join(" "), /Ethereum did not answer/);
});

test("an error in place of a nonce is not a zero nonce", async () => {
  stub({
    "*.publicnode.com": (u) => json([{ id: 1, result: "0x" + chainOf(u).id.toString(16) }, { id: 2, error: { message: "limit" } }, { id: 3, result: "0x" }]),
    "api.hyperliquid.xyz": core("missing"),
  });
  assert.equal((await lookup(evm)).sent, null);
});

test("a contract is a contract even with nonce 1 (EIP-161)", async () => {
  stub({
    "*.publicnode.com": (u, b) =>
      Array.isArray(b) ? rpc("0x1", "0x6080604052")(u) : json({ jsonrpc: "2.0", id: 1, result: "0x" }),
    "api.hyperliquid.xyz": core("missing"),
  });
  const o = await lookup(evm);
  assert.equal(o.sent, null);
  assert.ok(o.contract);
});

test("an EIP-7702 delegation is an account that signed", async () => {
  stub({ "*.publicnode.com": rpc("0x0", "0xef0100" + "22".repeat(20)), "api.hyperliquid.xyz": core("missing") });
  const o = await lookup(evm);
  assert.equal(o.sent, true);
  assert.equal(o.contract, undefined);
});

// ---------------------------------------------------------------- Bitcoin and Bitcoin Cash

const stats = (spent: number) => ({ funded_txo_count: 1, funded_txo_sum: 100, spent_txo_count: spent, spent_txo_sum: spent ? 100 : 0, tx_count: 1 + spent });
const zero = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
const esplora = (spent: number): Handler => () => json({ chain_stats: stats(spent), mempool_stats: zero });
const haskoin = (bch: { received: number; confirmed: number } | "down", btc?: { received: number; confirmed: number }): Handler => (u) => {
  const side = u.pathname.split("/")[1];
  const v = side === "bch" ? bch : btc;
  if (v === "down" || !v) return new Response("", { status: 503 });
  return json({ ...v, unconfirmed: 0, txs: 2 });
};
const btc: Detected = { chain: "btc", kind: "p2pkh", label: "BTC", address: "1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu" };

test("a Bitcoin key spent on the Bitcoin Cash side is exposed", async () => {
  stub({ "mempool.space": esplora(0), "api.haskoin.com": haskoin({ received: 100, confirmed: 0 }) });
  const o = await lookup(btc);
  assert.equal(o.sent, true);
  assert.ok(seenUrls.some((x) => x.includes("/bch/address/1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu/")));
});

test("Bitcoin: the Bitcoin Cash side not answering is 'not sure', not 'no'", async () => {
  stub({ "mempool.space": esplora(0), "api.haskoin.com": haskoin("down") });
  assert.equal((await lookup(btc)).sent, null);
  stub({ "mempool.space": esplora(0), "api.haskoin.com": haskoin({ received: 100, confirmed: 100 }) });
  const both = await lookup(btc);
  assert.deepEqual([both.sent, both.alsoOn], [false, "bch"]);
});

test("a Bitcoin Cash address spent on the Bitcoin side is exposed (CashAddr to legacy)", async () => {
  const bch: Detected = { chain: "bch", kind: "p2pkh", label: "BCH", address: "bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a" };
  stub({ "api.haskoin.com": haskoin({ received: 100, confirmed: 100 }, { received: 500, confirmed: 0 }) });
  assert.equal((await lookup(bch)).sent, true);
  assert.ok(seenUrls.some((x) => x.includes("/btc/address/1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu/")));
});

test("an explorer answer missing a field is 'not sure', not 'no'", async () => {
  stub({ "mempool.space": () => json({ chain_stats: { tx_count: 1 }, mempool_stats: zero }), "api.haskoin.com": haskoin({ received: 1, confirmed: 1 }) });
  assert.equal((await lookup(btc)).sent, null);
});

// ---------------------------------------------------------------- TON, Avalanche

test("TON: an account state we do not know is 'not sure'", async () => {
  const ton: Detected = { chain: "ton", kind: "user-friendly", label: "TON", address: "EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N" };
  stub({ "toncenter.com": () => json({ ok: true, result: { account_state: "nonexist" } }) });
  assert.equal((await lookup(ton)).sent, null);
  stub({ "toncenter.com": () => json({ ok: true, result: { account_state: "uninitialized" } }) });
  assert.equal((await lookup(ton)).sent, false);
});

test("Avalanche: an unfinished scan is 'not sure'", async () => {
  const avax: Detected = { chain: "avax-xp", kind: "address", label: "AVAX", address: "X-avax192x4xsdygcmcc2hutxfepkuuzme65vaa86c03a" };
  stub({ "data-api.avax.network": () => json({ utxos: [{ addresses: ["a"], threshold: 1 }], nextPageToken: "more" }) });
  assert.equal((await lookup(avax)).sent, null);
});

// ---------------------------------------------------------------- second review

test("a Hyperliquid API wallet is 'not sure' and names its main account; a vault has no key", async () => {
  const master = "0x2222222222222222222222222222222222222222";
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": (_u, b) => json(b.type === "userRole" ? { role: "agent", data: { user: master } } : {}) });
  const a = await lookup(evm);
  assert.equal(a.sent, null);
  assert.deepEqual(a.next, [master]);
  assert.doesNotMatch(a.notes.join(" "), /no actions on Hyperliquid/);
  assert.equal(a.apiWallet, true);
  assert.match(a.question ?? "", /API wallet/);
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": core("vault") });
  const v = await lookup(evm);
  assert.equal(v.keyless, true);
  assert.equal(v.controlled, true);
});

test("an empty nonce ('0x') is not a zero nonce", async () => {
  stub({ "*.publicnode.com": rpc("0x"), "api.hyperliquid.xyz": core("missing") });
  assert.equal((await lookup(evm)).sent, null);
});

test("a wrapped SegWit (3...) address spent only on Bitcoin Cash is 'not sure'", async () => {
  const p2sh: Detected = { chain: "btc", kind: "p2sh", label: "BTC", address: "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy" };
  stub({ "mempool.space": esplora(0), "api.haskoin.com": haskoin({ received: 100, confirmed: 0 }) });
  assert.equal((await lookup(p2sh)).sent, null);
});

test("a Bitcoin Cash address with no Bitcoin form is not stuck on 'not sure'", async () => {
  const { cashaddrEncode } = await import("./encoding.ts");
  const p2sh32 = cashaddrEncode("bitcoincash", 1, new Uint8Array(32).fill(7));
  stub({ "api.haskoin.com": haskoin({ received: 100, confirmed: 100 }) });
  const alone = await lookup({ chain: "bch", kind: "p2sh", label: "BCH", address: p2sh32 });
  assert.deepEqual([alone.sent, alone.alsoOn], [false, undefined]);
  stub({ "api.haskoin.com": haskoin({ received: 100, confirmed: 100 }, { received: 100, confirmed: 100 }) });
  const both = await lookup({ chain: "bch", kind: "p2pkh", label: "BCH", address: "bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a" });
  assert.deepEqual([both.sent, both.alsoOn], [false, "btc"]);
});

test("XRPL: an unreadable history for a missing account is 'not sure'", async () => {
  const xrp: Detected = { chain: "xrp", kind: "account", label: "XRP", address: "rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh" };
  stub({ "xrplcluster.com": (_u, b) => json(b.method === "account_info" ? { result: { error: "actNotFound" } } : { result: { error: "slowDown" } }) });
  const o = await lookup(xrp);
  assert.equal(o.sent, null);
  assert.match(o.notes.join(" "), /could not list the account's history/);
  stub({ "xrplcluster.com": (_u, b) => json(b.method === "account_info" ? { result: { error: "actNotFound" } } : { result: { ledger_index_min: 99000000, transactions: [] } }) });
  assert.equal((await lookup(xrp)).sent, null);
});

test("an API wallet with a chain that did not answer is not settled, and its main account is lowercased", async () => {
  const master = "0xAbCdEf0000000000000000000000000000000001";
  stub({
    "*.publicnode.com": (u) => (chainOf(u).name === "Arbitrum One" ? new Response("", { status: 503 }) : rpc("0x0")(u)),
    "api.hyperliquid.xyz": (_u, b) => json(b.type === "userRole" ? { role: "agent", data: { user: master } } : {}),
  });
  const a = await lookup(evm);
  assert.equal(a.apiWallet, true);
  assert.equal(a.retry, true);
  assert.match(a.notes.join(" "), /Arbitrum One did not answer/);
  assert.deepEqual(a.next, [master.toLowerCase()]);
});

// ---------------------------------------------------------------- NEAR

const NO_CODE = "11111111111111111111111111111111";
const ED = (n = 1) => `ed25519:${"A".repeat(42)}${n}`;
const SECP = "secp256k1:" + "B".repeat(87);
const PQ = "ml-dsa-65-hash:" + "C".repeat(44);
const FA = (pk: string) => ({ public_key: pk, access_key: { nonce: 1, permission: "FullAccess" } });
const FC = (pk: string) => ({ public_key: pk, access_key: { nonce: 1, permission: { FunctionCall: { allowance: null, receiver_id: "x.near", method_names: [] } } } });
const nearAcct = (id = "alice.near", kind = "named"): Detected => ({ chain: "near", kind, label: "NEAR", address: id });
const missing = { error: { name: "HANDLER_ERROR", cause: { name: "UNKNOWN_ACCOUNT", info: {} }, code: -32000 } };
/** The NEAR RPC: the account, and key pages keyed on after_key ("" for the first). */
const nearRpc = (account: unknown, pages: Record<string, unknown>, calls: any[] = []): Handler => (_u, b) => {
  calls.push(b);
  if (b.params.request_type === "view_account") return json(account);
  const page = pages[b.params.after_key ?? ""];
  return json(page ?? { result: { keys: [] } });
};
const acct = (extra: Record<string, unknown> = {}) => ({ result: { amount: "1", code_hash: NO_CODE, ...extra } });
const keys = (ks: unknown[], last_key?: string) => ({ result: { keys: ks, ...(last_key ? { last_key } : {}) } });

test("NEAR: a missing named account is 'no account', even when the key list is empty", async () => {
  for (const list of [keys([]), missing]) {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(missing, { "": list }) });
    const o = await lookup(nearAcct());
    assert.deepEqual([o.missing, o.sent, o.keyless], [true, null, undefined]);
  }
  stub({ "rpc.mainnet.fastnear.com": nearRpc(missing, { "": keys([]) }) });
  const u = await lookup(nearAcct("0u" + "a".repeat(51) + "g", "universal"));
  assert.deepEqual([u.sent, u.unused, u.missing], [false, true, undefined]);
});

// Fireblocks' public experiment (keys changed on chain 26 August 2026, written up 1 October 2026): an implicit account that moved from its Ed25519 key to ML-DSA-65.
const IMPLICIT = "fdffb331840d8fe4830dcc95b533fde827ce662e27f2780ccc2628faddff9215";
const IMPLICIT_KEY = "ed25519:J6WHpBTJbvhA14C3ZtJcUFTtyJfe2ugX3cpze5Yr3gV2";

test("NEAR implicit: the ID is its first key; once that key is removed, the page says so and says to keep the account open", async () => {
  const run = async (ks: unknown[], last?: string) => {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(acct(), { "": keys(ks, last) }) });
    return lookup(nearAcct(IMPLICIT, "implicit"));
  };
  const rotated = await run([FA(PQ)]);
  assert.deepEqual([rotated.sent, rotated.curve], [true, "ML-DSA-65"]);
  assert.match(rotated.notes[0], /implicit account: its ID is the Ed25519 public key it was created with/);
  assert.match(rotated.notes[1], /no longer controls the account.*keep the account open/);
  // Ed25519 is not cleared: the 2 December NSA advisory lists EdDSA among what to inventory.
  assert.doesNotMatch(rotated.notes.join(" "), /did not name|was not named/);
  const original = await run([FA(IMPLICIT_KEY), FA(PQ)]);
  assert.equal(original.curve, "Ed25519");
  assert.match(original.notes[0], /implicit account/);
  assert.doesNotMatch(original.notes.join(" "), /no longer controls/);
  // Not every key was read: the page cannot say the first key is gone.
  assert.doesNotMatch((await run([FA(ED(2))], ED(2))).notes.join(" "), /no longer controls/);
  // A named account gets none of this.
  stub({ "rpc.mainnet.fastnear.com": nearRpc(acct(), { "": keys([FA(PQ)]) }) });
  assert.doesNotMatch((await lookup(nearAcct())).notes.join(" "), /implicit/);
});

test("NEAR implicit: no account yet means its key is public anyway", async () => {
  stub({ "rpc.mainnet.fastnear.com": nearRpc(missing, { "": keys([]) }) });
  const o = await lookup(nearAcct(IMPLICIT, "implicit"));
  assert.equal(o.missing, true);
  assert.match(o.notes.join(" "), /A payment to it would create one controlled by the Ed25519 key the ID spells out/);
  assert.doesNotMatch(o.notes.join(" "), /did not name|was not named/);
});

test("NEAR: a funded 0u account that is not set up yet has published no key", async () => {
  for (const list of [keys([]), { error: { cause: { name: "UNINITIALIZED_ACCOUNT" } } }]) {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(acct({ state: "uninitialized", bootstrap_nonce: 0 }), { "": list }) });
    const o = await lookup(nearAcct("0u" + "a".repeat(51) + "g", "universal"));
    assert.deepEqual([o.sent, o.keyless, o.contract], [false, undefined, undefined]);
  }
});

test("NEAR: only full-access keys decide, and a gas full-access key is one", async () => {
  const run = async (ks: unknown[]) => {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(acct(), { "": keys(ks) }) });
    return lookup(nearAcct());
  };
  assert.equal((await run([FA(ED()), FA(SECP)])).curve, "secp256k1");
  assert.equal((await run([FC(ED()), { public_key: SECP, access_key: { permission: { GasKeyFullAccess: { balance: "1", num_nonces: 1 } } } }])).curve, "secp256k1");
  const edOnly = await run([FA(ED()), FC(SECP)]);
  assert.deepEqual([edOnly.sent, edOnly.curve], [true, "Ed25519"]);
  assert.match(edOnly.notes.join(" "), /function-call keys on secp256k1/);
  assert.deepEqual([(await run([FA(PQ)])).curve, (await run([FA(PQ)])).sent], ["ML-DSA-65", true]);
  const mixed = await run([FA(ED()), FA(PQ)]);
  assert.equal(mixed.curve, "Ed25519");
  assert.match(mixed.notes.join(" "), /ML-DSA-65 full-access key, but an Ed25519 key can still move its funds/);
});

test("NEAR: a key or permission of a kind we do not know is 'not sure', unless a secp256k1 key already decides", async () => {
  const run = async (ks: unknown[]) => {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(acct(), { "": keys(ks) }) });
    return lookup(nearAcct());
  };
  assert.equal((await run([FA(ED()), FA("falcon-512:xyz")])).sent, null);
  assert.equal((await run([{ public_key: ED(), access_key: { permission: { NewKind: {} } } }])).sent, null);
  assert.equal((await run([FA(SECP), FA("falcon-512:xyz")])).curve, "secp256k1");
});

test("NEAR: no full-access key is a contract when code is deployed, and locked when not", async () => {
  const run = async (a: unknown, ks: unknown[], d = nearAcct()) => {
    stub({ "rpc.mainnet.fastnear.com": nearRpc(a, { "": keys(ks) }) });
    return lookup(d);
  };
  assert.deepEqual((await run(acct({ code_hash: "DL2f5xmZ44cQRP6vBMt94rvseH5d5KKnAGis2WkTAsh1" }), [])).contract, { owners: [] });
  assert.deepEqual((await run(acct({ global_contract_hash: "2zodJZK2e4nnv5AqwCRnenNSmkikXhEd7PPY6BmfTmW4" }), [])).contract, { owners: [] });
  assert.deepEqual((await run(acct(), [], nearAcct("0s" + "ab".repeat(20), "deterministic"))).contract, { owners: [] });
  const locked = await run(acct(), [FC(ED())]);
  assert.deepEqual([locked.keyless, locked.sent], [true, false]);
  // A classical full-access key plus code: the verdict follows the key, and the card names the code too.
  const edCode = await run(acct({ code_hash: "DL2f5xmZ44cQRP6vBMt94rvseH5d5KKnAGis2WkTAsh1" }), [FA(ED())]);
  assert.equal(edCode.curve, "Ed25519");
  assert.match(edCode.notes.join(" "), /also runs contract code/);
  // Post-quantum keys plus contract code: the contract can act on whatever it checks.
  const pqCode = await run(acct({ code_hash: "DL2f5xmZ44cQRP6vBMt94rvseH5d5KKnAGis2WkTAsh1" }), [FA(PQ)]);
  assert.deepEqual([pqCode.contract, pqCode.curve], [{ owners: [] }, undefined]);
});

test("NEAR: more than 100 keys reads on past every Ed25519 key, and anything still unread is 'not sure'", async () => {
  const many = Array.from({ length: 100 }, (_, i) => FC(ED(i)));
  const calls: any[] = [];
  const run = async (pages: Record<string, unknown>) => {
    calls.length = 0;
    stub({ "rpc.mainnet.fastnear.com": nearRpc(acct(), pages, calls) });
    return lookup(nearAcct());
  };
  const AFTER = "ed25519:JEKNVnkbo3jma5nREBBJCDoXFVeKkD56V3xKrvRmWxFG";
  assert.equal((await run({ "": keys(many, ED(99)), [AFTER]: keys([]) })).sent, null);
  const third = calls.find((c) => c.params.after_key);
  assert.deepEqual([third.method, third.params.finality, third.params.limit, third.params.after_key], ["query", "final", 100, AFTER]);
  assert.equal((await run({ "": keys(many, ED(99)), [AFTER]: keys([FA(SECP)]) })).curve, "secp256k1");
  assert.equal((await run({ "": keys([...many.slice(1), FA(ED())], ED(99)), [AFTER]: keys([]) })).curve, "Ed25519");
  // Page 1 ends past the Ed25519 keys and page 2 is cut short too: keys are still unread.
  const SECP2 = "secp256k1:" + "D".repeat(87);
  assert.equal((await run({ "": keys([FC(SECP)], SECP), [SECP]: keys([FA(PQ)], SECP2) })).sent, null);
});

test("NEAR: a throttled or unreadable answer is 'not sure', never a verdict", async () => {
  stub({ "rpc.mainnet.fastnear.com": (_u, b) => (b.params.request_type === "view_account" ? json(acct()) : json({}, 429)) });
  assert.equal((await lookup(nearAcct())).retry, true);
  stub({ "rpc.mainnet.fastnear.com": nearRpc({ error: { message: "x" } }, { "": keys([FA(ED())]) }) });
  assert.equal((await lookup(nearAcct())).retry, true);
  stub({ "rpc.mainnet.fastnear.com": nearRpc(acct({ state: "frozen" }), { "": keys([FA(ED())]) }) });
  assert.equal((await lookup(nearAcct())).retry, true);
});

// ---------------------------------------------------------------- Hedera key lists

test("Hedera: a key list or threshold key is read for its curves", async () => {
  const leaf = (tag: string, fill = "ab") => `0a23${tag}21${"02" + fill.repeat(32)}`;
  const edLeaf = `0a22${"12"}20${"cd".repeat(32)}`;
  const threshold = (need: number, leaves: string[]) => {
    const list = leaves.join("");
    const inner = `08${need.toString(16).padStart(2, "0")}12${(list.length / 2).toString(16).padStart(2, "0")}${list}`;
    return `2a${(inner.length / 2).toString(16).padStart(2, "0")}${inner}`;
  };
  const run = async (key: string) => {
    stub({ "mainnet-public.mirrornode.hedera.com": () => json({ key: { _type: "ProtobufEncoded", key }, evm_address: "0x" + "1".repeat(40) }) });
    return lookup({ chain: "hbar", kind: "account", label: "HBAR", address: "0.0.10980431" });
  };
  // The reviewer's live account: 2-of-3, every member secp256k1.
  assert.equal((await run(threshold(2, [leaf("3a", "ab"), leaf("3a", "ac"), leaf("3a", "ad")]))).curve, "secp256k1");
  assert.equal((await run(threshold(2, [edLeaf, edLeaf]))).curve, "Ed25519");
  // One secp256k1 key cannot meet a 2-of-3 on its own; the others are Ed25519: no single curve decides.
  const mixed = await run(threshold(2, [leaf("3a"), edLeaf, edLeaf]));
  assert.deepEqual([mixed.sent, mixed.curve], [true, undefined]);
  assert.match(mixed.notes.join(" "), /cannot tell which curves/);
  assert.equal((await run("zz")).curve, undefined);
  // As on the node (DefaultKeyVerifier), a key listed twice counts twice: secp256k1 alone meets this 2-of-3.
  assert.equal((await run(threshold(2, [leaf("3a"), leaf("3a"), edLeaf]))).curve, "secp256k1");
  // A threshold above the number of keys is clamped to it.
  assert.equal((await run(threshold(5, [leaf("3a", "ab"), leaf("3a", "ac")]))).curve, "secp256k1");
  // A threshold of 0 counts as 1, as on the node: Ed25519 keys alone are not a secp256k1 key.
  assert.equal((await run(threshold(0, [edLeaf, edLeaf]))).curve, "Ed25519");
  // A contract key, plain (field 1) or delegatable (field 8): the contract's code controls the account.
  for (const key of ["0a0518ddf4b901", "420518ddf4b901"]) {
    const contract = await run(key);
    assert.deepEqual([contract.contract, contract.curve], [{ owners: [] }, undefined], key);
  }
  const vlen = (n: number) => { let s = ""; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; s += b.toString(16).padStart(2, "0"); } while (n); return s; };
  const field = (tag: string, body: string) => tag + vlen(body.length / 2) + body;
  const keyList = (keys: string[]) => field("32", keys.map((k) => field("0a", k)).join(""));
  const edKey = "1220" + "cd".repeat(32);
  // Nesting: Hedera allows 15 levels of key lists, and no more.
  const nest = (n: number) => { let k = edKey; for (let i = 0; i < n; i++) k = keyList([k]); return k; };
  assert.equal((await run(nest(15))).curve, "Ed25519");
  assert.equal((await run(nest(16))).curve, undefined);
  // A key longer than a Hedera transaction (6 KB) is not read: 150 Ed25519 keys are, 200 are not.
  assert.equal((await run(keyList(Array(150).fill(edKey)))).curve, "Ed25519");
  assert.equal((await run(keyList(Array(200).fill(edKey)))).curve, undefined);
});

test("XRPL: a key is found by its hash where it signed, and Ed25519 only when every key that can sign is", async () => {
  // Real key and address pairs: an XRPL account ID is RIPEMD-160 of SHA-256 of the master public key.
  const addr = (pk: string) => base58checkEncode(Uint8Array.from([0, ...createHash("ripemd160").update(createHash("sha256").update(Buffer.from(pk, "hex")).digest()).digest()]), XRP_ALPHABET);
  const EDA = "ED" + "11".repeat(32), SECPM = "02" + "22".repeat(32), EDR = "ED" + "33".repeat(32), SECPR = "03" + "44".repeat(32), SECPF = "02" + "55".repeat(32);
  const SECP1 = "02" + "77".repeat(32), SECP2 = "03" + "88".repeat(32), ED1 = "ED" + "99".repeat(32), ED2 = "ED" + "aa".repeat(32);
  const [A, M, RE, RS, F, B, S1, S2] = await Promise.all([EDA, SECPM, EDR, SECPR, SECPF, "ED" + "66".repeat(32), SECP1, SECP2].map(addr));
  const list = [{ SignerQuorum: 2, SignerEntries: [{ SignerEntry: { Account: S1, SignerWeight: 1 } }, { SignerEntry: { Account: S2, SignerWeight: 1 } }] }];
  const multi = (k1: string, k2: string) => tx(A, "", { Signers: [{ Signer: { Account: S1, SigningPubKey: k1 } }, { Signer: { Account: S2, SigningPubKey: k2 } }] });
  const INNER = 0x40010000, DISABLED = 0x00100000;
  const tx = (as: string, pk: string, extra: object = {}) => ({ tx_json: { Account: as, SigningPubKey: pk, ...extra } });
  const created = (acct: string, seq: number) => ({ ...tx(F, SECPF, { Destination: acct }), meta: { AffectedNodes: [{ CreatedNode: { LedgerEntryType: "AccountRoot", NewFields: { Account: acct, Sequence: seq } } }] } });
  type Opt = { seq?: number; flags?: number; owners?: number; regular?: string; latest?: unknown[]; signers?: unknown[]; delegates?: unknown[]; objPages?: number; objError?: boolean; missing?: boolean };
  let limits: number[] = [], objCalls = 0;
  const run = async (who: string, pages: unknown[][], o: Opt = {}) => {
    limits = [];
    objCalls = 0;
    let objPages = o.objPages ?? 0;
    stub({ "xrplcluster.com": (_u, b) => {
      const p = b.params[0];
      if (b.method === "account_info")
        return json(o.missing ? { result: { error: "actNotFound" } }
          : { result: { account_data: { Sequence: o.seq ?? 5, Flags: o.flags ?? 0, OwnerCount: o.owners, ...(o.regular ? { RegularKey: o.regular } : {}) }, signer_lists: o.signers ?? [] } });
      if (b.method === "account_objects")
        return objCalls++, json(o.objError ? { result: { error: "tooBusy" } } : { result: { account_objects: o.delegates ?? [], ...(objPages-- > 0 ? { marker: "m" } : {}) } });
      limits.push(p.limit);
      if (p.forward === false) return json({ result: { transactions: o.latest ?? [] } });
      const n = p.marker ?? 0;
      return json({ result: { ledger_index_min: 1, transactions: pages[n] ?? [], ...(n + 1 < pages.length ? { marker: n + 1 } : {}) } });
    } });
    return lookup({ chain: "xrp", kind: "account", label: "XRP", address: who });
  };
  const curve = async (who: string, pages: unknown[][], o: Opt = {}) => { const r = await run(who, pages, o); assert.equal(r.sent, true); return r.curve; };
  const key = async (who: string, pages: unknown[][], o: Opt = {}) => { const r = await run(who, pages, o); assert.deepEqual([r.sent, r.curve], [true, undefined]); return r.xrplKey; };

  assert.equal(await curve(A, [[tx(A, EDA)]]), "Ed25519");
  assert.equal(await curve(M, [[tx(M, SECPM)]]), undefined);
  // A regular key that signed: its curve counts; one that never signed leaves the curve unknown.
  assert.equal(await key(A, [[tx(A, EDA), tx(A, SECPR)]], { regular: RS }), "regular");
  // Both keys secp256k1: the master decides the advice, and the regular key is named too.
  const both = await run(M, [[tx(M, SECPM), tx(M, SECPR)]], { regular: RS });
  assert.deepEqual([both.xrplKey, both.notes], ["master", ["Its regular key, which signs for it too, is secp256k1."]]);
  // A secp256k1 master read on the first page decides: no further read for the unread regular key.
  await run(M, [[tx(M, SECPM)], [tx(M, SECPM)]], { regular: RE });
  assert.deepEqual(limits, [20]);
  assert.equal(await curve(A, [[tx(A, EDA), tx(A, EDR)]], { regular: RE }), "Ed25519");
  assert.equal(await curve(A, [[tx(A, EDA)]], { regular: RE }), "unknown");
  // ...unless it signed among the latest entries, read when the oldest did not settle it.
  assert.equal(await key(A, [[tx(A, EDA)], [tx(A, EDA)]], { regular: RS, latest: [tx(A, SECPR)] }), "regular");
  assert.equal(await curve(A, [[tx(A, EDA)], [tx(A, EDA)]], { regular: RE, latest: [tx(A, EDR)] }), "Ed25519");
  // A signer list: red when its signers were seen signing with secp256k1 keys that meet its quorum;
  // never Ed25519, since a signer's other keys are not read; secp256k1 signers below quorum are named.
  assert.equal(await curve(A, [[tx(A, EDA)]], { signers: list }), "unknown");
  assert.equal(await key(A, [[tx(A, EDA), multi(SECP1, SECP2)]], { signers: list }), "signers");
  assert.equal(await curve(A, [[tx(A, EDA), multi(ED1, ED2)]], { signers: list }), "unknown");
  assert.equal(await curve(A, [[tx(A, EDA)]], { signers: [{}] }), "unknown");
  for (const pages of [[[tx(A, EDA), multi(SECP1, ED2)]], [[tx(A, EDA), tx(A, "", { Signers: [{ Signer: { Account: S1, SigningPubKey: SECP1 } }] })]]]) {
    const some = await run(A, pages, { signers: list });
    assert.equal(some.curve, "unknown");
    assert.match(some.notes.join(" "), /Some of its signers have signed with secp256k1 keys/);
  }
  // A key that signed before and can no longer (a removed regular key) does not decide.
  assert.equal(await curve(A, [[tx(A, EDA), tx(A, SECPR)]]), "Ed25519");
  // Delegates it granted; a grant to it (it is someone's delegate) is no other key for it.
  assert.equal(await curve(A, [[tx(A, EDA)]], { delegates: [{ Account: A, Authorize: B }] }), "unknown");
  assert.equal(await key(A, [[tx(A, EDA), tx(A, SECPF, { Delegate: F })]], { delegates: [{ Account: A, Authorize: F }] }), "delegate");
  const twoDelegates = await run(A, [[tx(A, EDA), tx(A, EDR, { Delegate: RE })]], { delegates: [{ Account: A, Authorize: RE }, { Account: A, Authorize: B }] });
  assert.equal(twoDelegates.curve, "unknown");
  assert.equal(twoDelegates.notes.filter((n) => /delegates/.test(n)).length, 1, "one note for all delegates");
  // An account that owns nothing has no delegate: no scan.
  assert.equal(await curve(A, [[tx(A, EDA)]], { owners: 0, objPages: 9 }), "Ed25519");
  assert.equal(objCalls, 0);
  // Already unknown, with no transaction a delegate signed for it: no scan.
  await run(A, [[tx(A, EDA)]], { signers: list });
  assert.equal(objCalls, 0);
  assert.equal(await curve(A, [[tx(A, EDA)]], { delegates: [{ Account: B, Authorize: A }] }), "Ed25519");
  assert.equal(await curve(M, [[tx(M, SECPM), tx(M, EDR)]], { flags: DISABLED, regular: RE, delegates: [{ Account: B, Authorize: M }] }), "Ed25519");
  // A signer's key counts wherever it signed: it can sign for this account with any key of its own.
  assert.equal(await key(A, [[tx(A, EDA), multi(ED1, ED2), tx(B, "", { Signers: [{ Signer: { Account: S1, SigningPubKey: SECP1 } }, { Signer: { Account: S2, SigningPubKey: SECP2 } }] })]], { signers: list }), "signers");
  assert.equal(await curve(A, [[tx(A, EDA)]], { objPages: 1 }), "Ed25519");
  assert.equal(await curve(A, [[tx(A, EDA)]], { objPages: 9 }), "unknown");
  const busy = await run(A, [[tx(A, EDA)]], { objError: true });
  assert.deepEqual([busy.sent, busy.retry], [null, true]);
  // A disabled master key does not decide; the regular key does, when it signed.
  assert.equal(await key(M, [[tx(M, SECPM), tx(M, SECPR)]], { flags: DISABLED, regular: RS }), "regular");
  assert.equal(await curve(M, [[tx(M, SECPM), tx(M, EDR)]], { flags: DISABLED, regular: RE }), "Ed25519");
  assert.equal(await curve(M, [[tx(M, SECPM)]], { flags: DISABLED, signers: list }), "unknown");
  // Blackholed: no key can sign, unless it lets a delegate sign for it.
  const BLACKHOLE = "rrrrrrrrrrrrrrrrrrrrBZbvji";
  assert.equal((await run(BLACKHOLE, [[tx(A, EDA, { RegularKey: BLACKHOLE })]])).keyless, true);
  assert.equal((await run(M, [[tx(M, SECPM)]], { flags: DISABLED, regular: BLACKHOLE })).keyless, true);
  assert.notEqual((await run(M, [[tx(M, SECPM)]], { flags: DISABLED, regular: BLACKHOLE, delegates: [{ Account: M, Authorize: B }] })).keyless, true);
  // An account that owns nothing has no delegate: keyless at once, however crowded its directory.
  assert.equal((await run(M, [[tx(M, SECPM)]], { flags: DISABLED, regular: BLACKHOLE, owners: 0, objPages: 9 })).keyless, true);
  assert.equal(objCalls, 0);
  const crowded = await run(M, [[tx(M, SECPM)]], { flags: DISABLED, regular: BLACKHOLE, objPages: 9 });
  assert.deepEqual([crowded.keyless, crowded.curve], [undefined, "unknown"]);
  assert.match(crowded.notes.join(" "), /nobody holds a key for.*could not rule out a delegate/);
  assert.doesNotMatch(crowded.notes.join(" "), /regular key has not signed/);
  assert.equal(objCalls, 2, "the delegate scan runs once, two pages at most");
  // A black-hole regular key with a master key still enabled: the master decides.
  assert.equal(await curve(A, [[tx(A, EDA)]], { regular: BLACKHOLE }), "Ed25519");
  // A Batch's inner transactions carry no signature.
  assert.equal(await curve(A, [[tx(A, EDA), tx(A, "", { Flags: INNER })]]), "Ed25519");
  assert.equal(await curve(A, [[tx(A, "", { Flags: INNER }), tx(A, EDA)]]), "Ed25519");

  // Its key signed for another account, as that account's regular key or delegate (the delegate pays the
  // fee, so the transaction is in its history; a multi-signer's is not, hence the hedge below).
  const Y = B;
  for (const missing of [false, true]) {
    const asRegular = await run(RS, [[...(missing ? [] : [created(RS, 9)]), tx(Y, SECPR)]], { seq: 9, missing });
    assert.deepEqual([asRegular.sent, asRegular.curve], [true, undefined], `regular key, missing ${missing}`);
    const asDelegate = await run(A, [[...(missing ? [] : [created(A, 9)]), tx(Y, EDA, { Delegate: A })]], { seq: 9, missing });
    assert.deepEqual([asDelegate.sent, asDelegate.curve], [true, "Ed25519"], `delegate, missing ${missing}`);
    // Signed with its regular key as a delegate; a transaction of its own that others multi-signed.
    const regularDelegate = await run(A, [[...(missing ? [] : [created(A, 9)]), tx(Y, EDR, { Delegate: A })]], { seq: 9, missing });
    assert.equal(regularDelegate.sent, true, `delegate with its regular key, missing ${missing}`);
    const multiSigned = await run(A, [[...(missing ? [] : [created(A, 9)]), tx(A, "", { Signers: [{ Signer: { Account: Y, SigningPubKey: SECPF } }] })]], { seq: 9, missing });
    assert.equal(multiSigned.sent, true, `multi-signed own transaction, missing ${missing}`);
    // A Batch's inner transaction of its own (no signature; the outer Batch is in the other account's history).
    const inner = await run(A, [[...(missing ? [] : [created(A, 9)]), tx(A, "", { Flags: INNER })]], { seq: 9, missing });
    assert.equal(inner.sent, true, `Batch inner transaction, missing ${missing}`);
  }
  // Nothing signed in the first 20 entries: one more page of 100 is read; past that, not sure.
  const pay = tx(F, SECPF, { Destination: A });
  const later = await run(A, [[created(A, 9), ...Array(19).fill(pay)], [tx(Y, EDA, { Delegate: A })]], { seq: 9 });
  assert.deepEqual([later.sent, limits], [true, [20, 100]]);
  // It sent, but the first 20 entries are all incoming: the latest 20 show its master key.
  assert.equal(await curve(A, [[created(A, 3), ...Array(19).fill(pay)], [pay]], { seq: 9, latest: [tx(A, EDA)] }), "Ed25519");
  assert.deepEqual(limits, [20, 20]);
  for (const [pages, o] of [[[[created(A, 9)], [pay], [pay]], { seq: 9 }], [[[pay], [pay], [pay]], { missing: true }]] as [unknown[][], Opt][]) {
    const tooLong = await run(A, pages, o);
    assert.equal(tooLong.sent, null);
    assert.match(tooLong.notes.join(" "), /more history than this page reads/);
  }
  // It sent (its sequence moved on) but its master key's signature is not in what was read: XRPL's default.
  assert.equal(await curve(A, [[created(A, 3)]], { seq: 9 }), undefined);
  // Never signed, all of it read: green, with the multi-signer hedge; another's signature is not its key.
  for (const [pages, o] of [[[[created(A, 9), pay]], { seq: 9 }], [[[]], { missing: true }]] as [unknown[][], Opt][]) {
    const none = await run(A, pages, o);
    assert.equal(none.sent, false);
    assert.match(none.notes.join(" "), /multi-signature signers leaves no history of its own/);
  }
});

test("TRON: a lookup reads sends only; the card carries the rest", async () => {
  const t: Detected = { chain: "tron", kind: "account", label: "TRON", address: "TByCTtoVRLwQYdiaGwTocCjWLN6g3KHePD" };
  stub({ "api.trongrid.io": () => json({ success: true, data: [] }) });
  const o = await lookup(t);
  // What the old notes said is on the card itself now, for a lookup or an answer (verdict.ts leaks() and scope()).
  assert.deepEqual([o.sent, o.notes], [false, []]);
  stub({ "api.trongrid.io": () => json({ success: true, data: [{}] }) });
  assert.deepEqual(await lookup(t), { sent: true, notes: [], source: "Looked up just now on api.trongrid.io, from your browser." });
});

test("EVM: a green 0x result counts the chains it checked, names some it did not, NEAR, and near.com passkeys", async () => {
  stub({ "*.publicnode.com": rpc("0x0"), "api.hyperliquid.xyz": core("missing") });
  const notes = (await lookup(evm)).notes.join(" ");
  assert.match(notes, new RegExp(`on the ${EVM_CHAINS.length} EVM chains we checked \\(listed under What we check\\)`));
  assert.match(notes, /X Layer, ZKsync, Blast, Injective and others\) reveals the same key, and so does one from a NEAR account at this same 0x address/);
  assert.match(notes, /created with a passkey has a 0x address too, but no Ethereum key, so this result says nothing about it\. Its passkey's public key \(a P-256 key\) is published/);
});
