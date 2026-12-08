// node --test src/scripts/*.test.ts
// A bare 64-hex text is refused as a possible private key, and nothing is sent. Only when it could
// be a NEAR implicit account ID (lower case, a valid Ed25519 key) does the warning offer a lookup,
// and only the visitor's press on that button sends it, to one NEAR RPC (rpc.mainnet.fastnear.com) alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./test-dom.ts";

const { byId } = setupDom();
const IMPLICIT = "fdffb331840d8fe4830dcc95b533fde827ce662e27f2780ccc2628faddff9215";
// 32 bytes of 0x02: lower-case hex, but not a point on the Ed25519 curve.
const OFF_CURVE = "02".repeat(32);
const calls: { host: string; body: any }[] = [];
const json = (v: unknown) => new Response(JSON.stringify(v));
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  calls.push({ host: new URL(String(url)).host, body });
  return json(body.params.request_type === "view_account"
    ? { result: { amount: "1", code_hash: "11111111111111111111111111111111" } }
    : { result: { keys: [{ public_key: "ml-dsa-65-hash:39RCq4kfAifXhUNxv8Tj8FvDaUAU8cX6WAJA2NDtTwYt", access_key: { nonce: 1, permission: "FullAccess" } }] } });
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));
const input = byId["kc-input"];
const button = byId["kc-near-id"];
const paste = async (s: string) => {
  input.value = s;
  input.fire("input", { inputType: "insertFromPaste" });
  await tick();
};

test("an ID that could be a NEAR implicit account: the private-key warning, nothing sent, and a button to look it up", async () => {
  await paste(IMPLICIT);
  assert.equal(byId["kc-flag"].textContent, "Not an address");
  assert.equal(input.value, "");
  assert.equal(calls.length, 0);
  assert.equal(button.hidden, false);
  assert.match(byId["kc-body"].children.map((p: any) => p.textContent).join(" "), /press the button below: it sends the ID from your browser to rpc\.mainnet\.fastnear\.com, which sees your IP address/);
  assert.equal(byId["kc-near-wrap"].hidden, false);
  assert.match(button.textContent, /not a private key/);
});

test("pressing Check after the warning sends nothing, and the button is still offered", async () => {
  byId["kc-form"].fire("submit");
  await tick();
  assert.equal(calls.length, 0);
  assert.equal(button.hidden, false);
});

test("pressing it looks the account up on NEAR only, and the card says the first key is public but no longer in control", async () => {
  button.fire("click");
  await tick();
  await tick();
  assert.ok(calls.length > 0);
  assert.ok(calls.every((c) => c.host === "rpc.mainnet.fastnear.com" && c.body.params.account_id === IMPLICIT));
  assert.equal(byId["kc-flag"].textContent, "Post-quantum");
  assert.match(byId["kc-res-addr"].textContent, /NEAR.*ending 9215/);
  const body = byId["kc-body"].children.map((p: any) => p.textContent).join(" ");
  assert.match(body, /implicit account: its ID is the Ed25519 public key/);
  assert.match(body, /no longer controls the account/);
  assert.equal(button.hidden, true);
  assert.equal(byId["kc-near-wrap"].hidden, true);
  // A link must never carry a private key's shape.
  assert.equal(byId["kc-share-addr"].hidden, true);
});

test("text that cannot be a NEAR account ID (off the curve, upper case, a payment link, text after a ?) gets no button", async () => {
  for (const s of [OFF_CURVE, IMPLICIT.toUpperCase(), `bitcoin:${IMPLICIT}?amount=1`, `${IMPLICIT}?abandon ability able`]) {
    calls.length = 0;
    await paste(s);
    assert.equal(byId["kc-flag"].textContent, "Not an address");
    assert.equal(button.hidden, true, s);
    assert.match(byId["kc-body"].children.map((p: any) => p.textContent).join(" "), /This one cannot be looked up/);
    assert.equal(calls.length, 0);
  }
});

test("Clear drops the held ID: the button cannot look it up later", async () => {
  await paste(IMPLICIT);
  calls.length = 0;
  byId["kc-clear"].fire("click");
  button.fire("click");
  await tick();
  assert.equal(calls.length, 0);
});

test("a quoted ID is offered too, and only the ID is sent, once, however often the button is pressed", async () => {
  await paste(`"${IMPLICIT}".`);
  assert.equal(button.hidden, false);
  calls.length = 0;
  button.fire("click");
  button.fire("click");
  await tick();
  await tick();
  assert.ok(calls.length > 0);
  assert.ok(calls.every((c) => c.body.params.account_id === IMPLICIT));
  assert.equal(calls.filter((c) => c.body.params.request_type === "view_account").length, 1);
});

test("typing after the warning drops the held ID: the button cannot look it up later", async () => {
  await paste(IMPLICIT);
  assert.equal(button.hidden, false);
  await paste("hello");
  calls.length = 0;
  button.fire("click");
  await tick();
  assert.equal(calls.length, 0);
});
