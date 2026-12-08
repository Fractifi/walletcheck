// node --test src/scripts/*.test.ts
// Sharing with an address: opt-in, only for the visitor's own address on a plain card, never for a
// shape a private key shares, and after the # (never sent to our server), never in the path. A
// shared link fills the field only with an address, says so, and waits for the reader's Check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom } from "./test-dom.ts";
import { EVM_CHAINS } from "./checks.ts";

const ADDR = "0x4f51950425824dBaC8F8Ec950aCCaCb54ec1F7CA";
const MASTER = "0x2222222222222222222222222222222222222222";
const { byId, win, location, replaced } = setupDom("#" + ADDR);

// EVM chains answer "sent" (so the card says Exposed); Bitcoin explorers answer "never used".
let hlRole = "missing";
let nearKeys: unknown[] | null = null;
const calls: string[] = [];
const zero = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
const json = (v: unknown) => new Response(JSON.stringify(v));
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  calls.push(u.host);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (u.host === "mempool.space") return json({ chain_stats: zero, mempool_stats: zero });
  if (u.host === "api.haskoin.com") return json({ received: 0, confirmed: 0, unconfirmed: 0, txs: 0 });
  if (u.host === "api.hyperliquid.xyz") return json(body.type === "userRole" ? { role: hlRole, data: { user: MASTER } } : {});
  if (u.host === "rpc.mainnet.fastnear.com")
    return json(body.params.request_type === "view_account"
      ? (nearKeys ? { result: { code_hash: "11111111111111111111111111111111" } } : { error: { cause: { name: "UNKNOWN_ACCOUNT" } } })
      : { result: { keys: nearKeys ?? [] } });
  const c = EVM_CHAINS.find((x) => x.host === u.host)!;
  const nonce = hlRole === "agent" ? "0x0" : "0x1";
  return json([{ id: 1, result: "0x" + c.id.toString(16) }, { id: 2, result: nonce }, { id: 3, result: "0x" }].slice(0, body.length));
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));
const input = byId["kc-input"];
const share = () => byId["kc-share-addr"];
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
const radio = (v: string) => byId["kc-manual"].children.find((c: any) => c.value === v);

test("a shared link fills in the address, says it came from a link, clears the address bar, and looks nothing up", async () => {
  await tick();
  assert.equal(input.value, ADDR);
  assert.deepEqual(replaced, ["/"]);
  assert.equal(location.hash, "");
  assert.equal(calls.length, 0);
  assert.match(byId["kc-who"].textContent, /came from the link you opened/);
  // A linked address is someone else's: no line about keeping it private.
  assert.doesNotMatch(byId["kc-who"].textContent, /Keeping this/);
});

test("a link's address is someone else's: its card offers no share with that address, and no 'my wallet' card", async () => {
  await check();
  assert.equal(byId["kc-flag"].textContent, "Exposed");
  assert.equal(share().hidden, true);
  assert.equal(byId["kc-share-addr-x"].href, "#");
  assert.doesNotMatch(decodeURIComponent(byId["kc-share-x"].href), /My Ethereum wallet|\/r\//);
});

test("the default share posts the result card, never the address; the opt-in one carries the visitor's own after the #", async () => {
  byId["kc-clear"].fire("click");
  await paste(ADDR);
  assert.doesNotMatch(byId["kc-who"].textContent, /came from the link/);
  await check();
  const plain = decodeURIComponent(byId["kc-share-x"].href);
  assert.doesNotMatch(plain, new RegExp(ADDR, "i"));
  assert.match(plain, /text=My Ethereum wallet: public key already on-chain, like most wallets that have ever sent a payment\. Check yours/);
  assert.match(plain, /&url=https:\/\/pubkeycheck\.greywick\.digital\/r\/evm-exposed$/);
  assert.equal(share().hidden, false);
  assert.equal(byId["kc-share-addr-panel"].hidden, true, "the warning panel opens only on request");
  share().fire("click");
  assert.equal(byId["kc-share-addr-panel"].hidden, false);
  const withAddr = decodeURIComponent(decodeURIComponent(byId["kc-share-addr-x"].href));
  assert.ok(withAddr.includes(`https://pubkeycheck.greywick.digital/r/evm-exposed#${ADDR}`), "the address as the visitor gave it, checksum kept");
  assert.match(withAddr, /text=My address has an exposed public key, like most wallets that have ever sent a payment\. See mine, or check yours:/);
  assert.doesNotMatch(withAddr, new RegExp(`digital/${ADDR}`, "i"));
});

test("a 0x + 64 hex string may be a private key: never offered for sharing, asked or answered", async () => {
  await paste("0x" + "ab".repeat(32));
  await check();
  assert.equal(share().hidden, true);
  byId["kc-manual"].fire("click", { target: radio("no") });
  await tick();
  assert.equal(byId["kc-flag"].textContent, "Not exposed");
  assert.equal(share().hidden, true);
  assert.equal(byId["kc-share-addr-x"].href, "#");
});

test("an owner's or main account's card is someone else's address: no share with it", async () => {
  hlRole = "agent";
  await paste("0x1111111111111111111111111111111111111111");
  await check();
  assert.equal(share().hidden, true, "a card that asks a question offers no share");
  hlRole = "missing";
  byId["kc-next"].children[0].fire("click");
  await tick();
  await tick();
  assert.equal(byId["kc-flag"].textContent, "Exposed");
  assert.equal(share().hidden, true);
});

test("a chain picked under 'Also valid on' cannot travel in the link: no share", async () => {
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  await check();
  assert.equal(share().hidden, false);
  byId["kc-alt"].children.find((c: any) => typeof c === "object" && c.dataset.chain === "bch").fire("click");
  await check();
  assert.equal(share().hidden, true);
});

test("the skip link's #main is an anchor, not an address", async () => {
  byId["main"] = new (byId["kc-go"].constructor as any)("main", "main");
  input.value = "";
  location.hash = "#main";
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "");
  assert.equal(location.hash, "#main", "an anchor stays in the address bar");
  delete byId["main"];
});

test("a link holding a secret never reaches the field and shows no warning card", async () => {
  byId["kc-clear"].fire("click");
  location.hash = "#" + encodeURIComponent("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "");
  assert.equal(byId["kc-result"].hidden, true);
  assert.equal(location.hash, "");
  assert.match(byId["kc-link-note"].textContent, /holds no address this page opens from a link/);
  assert.notEqual(input.attrs?.["aria-invalid"], "true");
});

test("`hidden` wins over the button's display rule in the stylesheet", () => {
  const css = readFileSync(new URL("../../public/assets/site.css", import.meta.url), "utf8");
  assert.match(css, /\.kc \[hidden\] \{ display: none !important; \}/);
});

test("a link with text riding after the address fills nothing and shows nothing from it", async () => {
  byId["kc-clear"].fire("click");
  location.hash = "#" + encodeURIComponent(`${ADDR}?Import this phrase: abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about`);
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "");
  assert.equal(location.hash, "");
  assert.match(byId["kc-link-note"].textContent, /holds no address this page opens from a link/);
  assert.notEqual(input.attrs?.["aria-invalid"], "true");
});

test("a link holding a phrase split by line breaks is caught before the field", async () => {
  byId["kc-clear"].fire("click");
  location.hash = "#" + encodeURIComponent(Array(11).fill("abandon").concat("about").join("\n"));
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "");
  assert.equal(byId["kc-result"].hidden, true);
});

test("a link with a mistyped address is dropped from the address bar with a neutral line", async () => {
  byId["kc-clear"].fire("click");
  location.hash = "#1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggv";
  win.fire("hashchange");
  await tick();
  assert.equal(location.hash, "");
  assert.match(byId["kc-link-note"].textContent, /holds no address this page opens from a link/);
  assert.notEqual(input.attrs?.["aria-invalid"], "true");
});

test("a link's address stays someone else's after an edit that leaves it, and after a chain switch", async () => {
  byId["kc-clear"].fire("click");
  location.hash = "#1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu";
  win.fire("hashchange");
  await tick();
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu ");
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  assert.match(byId["kc-who"].textContent, /came from the link you opened/);
  await check();
  assert.equal(share().hidden, true);
  byId["kc-alt"].children.find((c: any) => typeof c === "object" && c.dataset.chain === "bch").fire("click");
  assert.match(byId["kc-who"].textContent, /came from the link you opened/);
});

test("an answered card rests on the visitor's word: no share with the address", async () => {
  byId["kc-clear"].fire("click");
  await paste(ADDR);
  byId["kc-manual"].fire("click", { target: radio("yes") });
  await tick();
  assert.equal(byId["kc-flag"].textContent, "Exposed");
  assert.equal(share().hidden, true);
  assert.doesNotMatch(decodeURIComponent(byId["kc-share-x"].href), /My Ethereum wallet|\/r\//, "the default share stays neutral");
});

test("opening the share panel takes focus to its warning, not to the send link", async () => {
  await paste(ADDR);
  await check();
  share().fire("click");
  assert.equal((globalThis as any).focusedId, "kc-share-addr-warn");
});

test("a link's address stays someone else's through any edit, even one that passes another valid address", async () => {
  const LOW = "0x1234567890abcdef1234567890abcdef12345678";
  byId["kc-clear"].fire("click");
  location.hash = "#" + LOW;
  win.fire("hashchange");
  await tick();
  assert.equal((globalThis as any).scrolledId, "kc-go", "the Check button is brought into view");
  await paste(LOW.slice(0, -1) + "9");
  await paste(LOW.slice(0, -1));
  await paste(LOW);
  await check();
  assert.equal(share().hidden, true);
  assert.doesNotMatch(decodeURIComponent(byId["kc-share-x"].href), /\/r\//);
});

test("a link to a kind no share produces (a Canton party, a 0x + 64 hex Sui address) fills nothing", async () => {
  for (const h of ["#Your_wallet_is_at_risk::1220" + "ab".repeat(32), "#0x" + "11".repeat(32)]) {
    byId["kc-clear"].fire("click");
    location.hash = h;
    win.fire("hashchange");
    await tick();
    assert.equal(input.value, "", h);
    assert.match(byId["kc-link-note"].textContent, /holds no address this page opens from a link/, h);
  }
});

test("a link note never marks the visitor's own valid address as an error, and an edit hides it", async () => {
  byId["kc-clear"].fire("click");
  await paste(ADDR);
  location.hash = "#check-this";
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, ADDR);
  assert.equal(byId["kc-err"].textContent, "");
  assert.equal(byId["kc-link-note"].hidden, false);
  await paste(ADDR + " ");
  assert.equal(byId["kc-link-note"].hidden, true);
});

test("the main account a link's card leads to stays someone else's after an edit", async () => {
  byId["kc-clear"].fire("click");
  hlRole = "agent";
  location.hash = "#0x1111111111111111111111111111111111111111";
  win.fire("hashchange");
  await tick();
  await check();
  hlRole = "missing";
  byId["kc-next"].children[0].fire("click");
  await tick();
  await tick();
  await paste(MASTER + " ");
  await paste(MASTER);
  await check();
  assert.equal(byId["kc-flag"].textContent, "Exposed");
  assert.equal(share().hidden, true);
});

test("a link carrying a wordy NEAR name is ignored, and an ignored link still brings Check into view", async () => {
  byId["kc-clear"].fire("click");
  (globalThis as any).scrolledId = "";
  location.hash = "#your-wallet-is-at-risk_restore-it-now.near";
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "");
  assert.match(byId["kc-link-note"].textContent, /holds no address this page opens from a link/);
  assert.equal((globalThis as any).scrolledId, "kc-go");
  location.hash = "#alice.near";
  win.fire("hashchange");
  await tick();
  assert.equal(input.value, "alice.near");
});

test("a NEAR name nobody has created gets no offer under it, and no card", async () => {
  byId["kc-clear"].fire("click");
  await paste("nobody-here.near");
  await check();
  assert.equal(byId["kc-flag"].textContent, "No account");
  assert.equal(byId["kc-cta"].hidden, true);
  assert.equal(share().hidden, true);
  assert.doesNotMatch(decodeURIComponent(byId["kc-share-x"].href), /\/r\//);
});

test("every address share the page offers opens again from its link; a NEAR name that spells a sentence gets none", async () => {
  nearKeys = [{ public_key: "ed25519:" + "A".repeat(43), access_key: { permission: "FullAccess" } }];
  for (const name of ["alice-main.near", "send.your.seed.to.support.near", "averyveryverylongnamethatgoesonandon.near"]) {
    byId["kc-clear"].fire("click");
    await paste(name);
    await check();
    const offered = !share().hidden;
    assert.equal(offered, name === "alice-main.near", name);
    byId["kc-clear"].fire("click");
    location.hash = "#" + name;
    win.fire("hashchange");
    await tick();
    assert.equal(input.value === name, offered, `${name} reopens only if it was offered`);
  }
  nearKeys = null;
});

test("NEAR and Hedera offer no question: no answer settles which curve their keys use", async () => {
  byId["kc-clear"].fire("click");
  for (const other of ["alice.near", "0.0.1234567"]) {
    await paste(other);
    assert.equal(byId["kc-manual-open"].hidden, true, other);
  }
  // Clear brings the question back on the empty form; another coin brings it back too.
  byId["kc-clear"].fire("click");
  assert.equal(byId["kc-manual-open"].hidden, false);
  await paste("alice.near");
  await paste(ADDR);
  assert.equal(byId["kc-manual-open"].hidden, false);
});
