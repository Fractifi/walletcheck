// node --test src/scripts/*.test.ts
// The page wiring, driven through a minimal fake DOM: the cases where a visitor could be left
// with a stuck button, a stale card, a vanished secret warning, the offer between a card and its
// question, or an answer that forgets what the lookup found.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./test-dom.ts";
import { EVM_CHAINS } from "./checks.ts";
import { STAKE_QUESTION } from "./verdict.ts";

const { byId } = setupDom();
const MASTER = "0x2222222222222222222222222222222222222222";

// Bitcoin explorers answer "never used"; EVM chains answer "never sent" and Hyperliquid calls the
// address an API wallet. A test may hold the answers back to keep a run in flight.
let hold: Promise<void> = Promise.resolve();
let hlRole = "agent";
const zero = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  await hold;
  const u = new URL(String(url));
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (u.host === "mempool.space") return json({ chain_stats: zero, mempool_stats: zero });
  if (u.host === "api.haskoin.com") return json({ received: 0, confirmed: 0, unconfirmed: 0, txs: 0 });
  if (u.host === "api.hyperliquid.xyz") return json(body.type === "userRole" ? { role: hlRole, data: { user: MASTER, master: MASTER } } : {});
  const c = EVM_CHAINS.find((x) => x.host === u.host);
  assert.ok(c, `unexpected host ${u.host}`);
  return json([{ id: 1, result: "0x" + c.id.toString(16) }, { id: 2, result: "0x0" }, { id: 3, result: "0x" }]);
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));
const input = byId["kc-input"], go = byId["kc-go"], status = byId["kc-status"];
const legend = byId["kc-manual"].children[0];
const radio = (v: string) => byId["kc-manual"].children.find((c: any) => c.value === v);
const buttons = () => byId["kc-next"].children.map((b: any) => b.textContent);
// As a browser does it: the paste event first, then the new value and its input event.
const paste = async (s: string) => {
  input.fire("paste");
  // A paste into a one-line field turns line breaks into spaces (assigning .value drops them).
  input.value = s.replace(/\r\n|\r|\n/g, " ");
  input.fire("input", { inputType: "insertFromPaste" });
  await tick();
};
const check = async () => {
  byId["kc-form"].fire("submit");
  await tick();
  await tick();
};

test("switching chain while a lookup runs gives the button back, and the stale result never shows", async () => {
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  await check();
  assert.notEqual(status.textContent, "");
  let release!: () => void;
  hold = new Promise((r) => (release = r));
  byId["kc-form"].fire("submit");
  await tick();
  assert.equal(go.disabled, true);
  const bch = byId["kc-alt"].children.find((c: any) => typeof c === "object" && c.dataset.chain === "bch");
  try {
    bch.fire("click");
    assert.equal(status.textContent, "", "the previous chain's verdict leaves the live region");
  } finally {
    release();
    hold = Promise.resolve();
  }
  await tick();
  await tick();
  assert.equal(go.disabled, false);
  assert.equal(go.textContent, "Check address");
  assert.equal(byId["kc-result"].hidden, true);
});

test("a real result shows the offer", async () => {
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  await check();
  assert.equal(byId["kc-result"].hidden, false);
  assert.equal(byId["kc-cta"].hidden, false);
  assert.equal(byId["kc-side-note"].hidden, false);
});

test("a pasted secret keeps its warning, clears the field and the old address's lines, and shows no offer", async () => {
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  assert.notEqual(byId["kc-who"].textContent, "");
  await paste("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  assert.equal(input.value, "");
  assert.equal(byId["kc-result"].hidden, false);
  assert.match(byId["kc-title"].textContent, /recovery phrase/);
  assert.equal(byId["kc-cta"].hidden, true);
  assert.equal(byId["kc-side-note"].hidden, true, "no \"your address was never sent\" under a refused secret");
  assert.equal(byId["kc-who"].textContent, "");
});

test("a card that asks the question has no offer between it and the question", async () => {
  await paste("0x" + "ab".repeat(32));
  await check();
  assert.equal(byId["kc-manual"].hidden, false);
  assert.equal(byId["kc-cta"].hidden, true);
});

test("a stake address gets the stake question even when the visitor opens it by hand", async () => {
  await paste("stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw");
  assert.equal(legend.textContent, STAKE_QUESTION);
});

test("answering for a Hyperliquid API wallet keeps its main account and gives API-wallet advice", async () => {
  await paste("0x1111111111111111111111111111111111111111");
  await check();
  assert.match(legend.textContent, /API wallet/);
  assert.deepEqual(buttons(), ["Check the main account"]);
  byId["kc-manual"].fire("click", { target: radio("yes") });
  await tick();
  assert.equal(byId["kc-title"].textContent, "From your answer: this API wallet's key is public.");
  assert.deepEqual(buttons(), ["Check the main account"]);
  assert.equal(byId["kc-next"].hidden, false);
  assert.ok(byId["kc-do"].children.some((li: any) => /revoke it/.test(li.textContent)));
  byId["kc-manual"].fire("click", { target: radio("unsure") });
  await tick();
  assert.ok(byId["kc-body"].children.some((p: any) => /bot, script or app/.test(p.textContent)));
});

test("a new address forgets the API wallet: answering for it gives that address's own card", async () => {
  await paste("0x1111111111111111111111111111111111111111");
  await check();
  assert.match(legend.textContent, /API wallet/);
  await paste("0x" + "ab".repeat(32));
  byId["kc-manual"].fire("click", { target: radio("yes") });
  await tick();
  assert.equal(byId["kc-title"].textContent, "From your answer: this address has revealed its public key.");
  assert.deepEqual(buttons(), []);
});

test("a sub-account's button names the account that runs it", async () => {
  hlRole = "subAccount";
  await paste("0x3333333333333333333333333333333333333333");
  await check();
  hlRole = "agent";
  assert.equal(byId["kc-title"].textContent, "Another account's key controls this one.");
  assert.deepEqual(buttons(), ["Check the account that runs it"]);
});

test("checking the main account forgets the API wallet, even when the answer comes before the lookup", async () => {
  await paste("0x1111111111111111111111111111111111111111");
  await check();
  let release!: () => void;
  hold = new Promise((r) => (release = r));
  try {
    byId["kc-next"].children[0].fire("click");
    await tick();
    byId["kc-manual"].fire("click", { target: radio("yes") });
    await tick();
  } finally {
    release();
    hold = Promise.resolve();
  }
  await tick();
  assert.equal(byId["kc-title"].textContent, "From your answer: this address has revealed its public key.");
  assert.deepEqual(buttons(), []);
});

test("before Check, an address kept private is pointed to the question; a NEAR account is told there is none", async () => {
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  assert.match(byId["kc-who"].textContent, /Keeping this address private\? Answer one question instead\./);
  await paste("toly_sol.near");
  assert.match(byId["kc-who"].textContent, /It can only be checked with a lookup\./);
  assert.doesNotMatch(byId["kc-who"].textContent, /Answer one question/);
});

test("a Canton party's card links to the post-quantum PoC page, and the next card drops the link", async () => {
  await paste("alice::1220" + "ab".repeat(32));
  await check();
  assert.equal(byId["kc-more"].hidden, false);
  assert.deepEqual([byId["kc-more-a"].textContent, byId["kc-more-a"].href], ["See our post-quantum PoC", "/canton-pq"]);
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  await check();
  assert.equal(byId["kc-more"].hidden, true);
});
