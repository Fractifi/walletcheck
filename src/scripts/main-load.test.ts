// node --test src/scripts/*.test.ts
// The loading steps name the chain that is really being asked: a 1... address checked as Bitcoin Cash
// says so, not "Bitcoin, legacy (1...)" next to the Bitcoin Cash explorer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, setupDom } from "./test-dom.ts";

const { byId } = setupDom();
for (const id of ["kc-load", "kc-steps", "kc-load-addr"]) byId[id] = new El("div", id);
const zero = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
const json = (v: unknown) => new Response(JSON.stringify(v));
globalThis.fetch = (async (url: string | URL) => {
  const u = new URL(String(url));
  if (u.host === "mempool.space") return json({ chain_stats: zero, mempool_stats: zero });
  if (u.host === "api.haskoin.com") return json({ received: 0, confirmed: 0, unconfirmed: 0, txs: 0 });
  throw new Error(`unexpected ${u.host}`);
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));
const input = byId["kc-input"];

test("a chain picked under 'Also valid on' is the one the loading steps name", async () => {
  input.value = "1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu";
  input.fire("input", { inputType: "insertFromPaste" });
  await tick();
  byId["kc-alt"].children.find((c: any) => typeof c === "object" && c.dataset.chain === "bch").fire("click");
  byId["kc-form"].fire("submit");
  await tick();
  await tick();
  const [recognized, asking] = byId["kc-steps"].children.map((li: El) => li.textContent);
  assert.equal(recognized, "Recognized as Bitcoin Cash (same address format)");
  assert.match(asking, /api\.haskoin\.com/);
});
