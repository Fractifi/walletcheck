// node --test src/scripts/*.test.ts
// The decision rules with the network stubbed per host. Each case is a way a lookup could
// show a green "not exposed" it has not earned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookup, EVM_CHAINS } from "./checks.ts";
import type { Detected } from "./detect.ts";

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
  assert.equal((await lookup(evm)).sent, false);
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
  assert.equal((await lookup(btc)).sent, false);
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
  assert.equal((await lookup({ chain: "bch", kind: "p2sh", label: "BCH", address: p2sh32 })).sent, false);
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
