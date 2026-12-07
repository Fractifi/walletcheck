// node --test src/scripts/*.test.ts
// Sharing with an address: opt-in only, and the address travels after the # (never sent to a
// server), never in the path. A shared link fills the field and waits for the reader's Check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./test-dom.ts";
import { EVM_CHAINS } from "./checks.ts";

const ADDR = "0x4f51950425824dBaC8F8Ec950aCCaCb54ec1F7CA";
const { byId, win, location, replaced } = setupDom("#" + ADDR);

const calls: string[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  calls.push(u.host);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (u.host === "api.hyperliquid.xyz") return new Response(JSON.stringify({ role: "missing" }));
  const c = EVM_CHAINS.find((x) => x.host === u.host)!;
  return new Response(JSON.stringify([{ id: 1, result: "0x" + c.id.toString(16) }, { id: 2, result: "0x1" }, { id: 3, result: "0x" }].slice(0, body.length)));
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));

test("a shared link fills in the address, clears it from the address bar, and looks nothing up", async () => {
  await tick();
  assert.equal(byId["kc-input"].value, ADDR);
  assert.deepEqual(replaced, ["/"]);
  assert.equal(location.hash, "");
  assert.equal(calls.length, 0);
});

test("the default share carries no address; the opt-in one carries it after the #", async () => {
  byId["kc-form"].fire("submit");
  await tick();
  await tick();
  assert.equal(byId["kc-result"].hidden, false);
  const plain = decodeURIComponent(byId["kc-share-x"].href);
  assert.doesNotMatch(plain, new RegExp(ADDR, "i"));
  assert.equal(byId["kc-share-addr"].hidden, false);
  assert.equal(byId["kc-share-addr-panel"].hidden, true, "the warning panel opens only on request");
  byId["kc-share-addr"].fire("click");
  assert.equal(byId["kc-share-addr-panel"].hidden, false);
  const withAddr = decodeURIComponent(decodeURIComponent(byId["kc-share-addr-x"].href));
  assert.ok(withAddr.toLowerCase().includes(`https://pubkeycheck.greywick.digital/#${ADDR.toLowerCase()}`), withAddr);
  assert.match(withAddr, /text=My address has an exposed public key, like most wallets that have ever sent a payment\. See mine, or check yours:/);
  assert.doesNotMatch(withAddr, new RegExp(`digital/${ADDR}`, "i"));
});

test("the skip link's #main is an anchor, not an address", async () => {
  byId["main"] = new (byId["kc-go"].constructor as any)("main", "main");
  byId["kc-input"].value = "";
  location.hash = "#main";
  win.fire("hashchange");
  await tick();
  assert.equal(byId["kc-input"].value, "");
  assert.equal(location.hash, "#main", "an anchor stays in the address bar");
  delete byId["main"];
});

test("a shared link holding a secret is refused like a paste, with no share offered", async () => {
  location.hash = "#" + encodeURIComponent("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  win.fire("hashchange");
  await tick();
  assert.equal(byId["kc-input"].value, "");
  assert.match(byId["kc-title"].textContent, /recovery phrase/);
  assert.equal(byId["kc-share-addr"].hidden, true);
});
