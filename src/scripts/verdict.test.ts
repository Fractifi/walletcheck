// node --test src/scripts/*.test.ts
// The words a visitor reads for the cases where a wrong tone or a missing caveat misleads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verdictFor } from "./verdict.ts";
import type { Detected } from "./detect.ts";
import type { Observation } from "./checks.ts";

const obs = (o: Partial<Observation>): Observation => ({ sent: null, notes: [], source: "test", ...o });
const btc: Detected = { chain: "btc", kind: "p2pkh", label: "BTC", address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" };

test("an early Bitcoin key with no address history keeps the pay-to-public-key caveat", () => {
  const v = verdictFor(btc, obs({ sent: false, unused: true }));
  assert.match(v.body.join(" "), /pay-to-public-key/);
  assert.match(v.body.join(" "), /2009 and 2010/);
  assert.doesNotMatch(v.title, /not on-chain/);
});

test("Litecoin's caveat does not claim 2009", () => {
  const v = verdictFor({ ...btc, chain: "ltc" }, obs({ sent: false }));
  assert.doesNotMatch(v.body.join(" "), /2009/);
});

test("an exposed key on a curve Drake did not name is information, without the 8-to-12-week advice", () => {
  const ton: Detected = { chain: "ton", kind: "user-friendly", label: "TON", address: "EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N" };
  const v = verdictFor(ton, obs({ sent: true }));
  assert.equal(v.tone, "info");
  assert.doesNotMatch(v.actions.join(" "), /8 to 12/);
  const x = verdictFor(btc, obs({ sent: true }));
  assert.equal(x.tone, "bad");
});

test("a keyless account gets its own card", () => {
  const v = verdictFor({ chain: "evm", kind: "account", label: "EVM", address: "0x000000000000000000000000000000000000dEaD" }, obs({ sent: false, keyless: true }));
  assert.equal(v.flag, "No key");
});

test("'try again' only when a retry can change the answer", () => {
  assert.match(verdictFor(btc, obs({ sent: null, retry: true })).body.join(" "), /Try again/);
  assert.doesNotMatch(verdictFor(btc, obs({ sent: null })).body.join(" "), /Try again/);
});

test("a Cardano stake answer talks about the stake key, not payments", () => {
  const stake: Detected = { chain: "ada", kind: "stake", label: "ADA", address: "stake1u9..." };
  const v = verdictFor(stake, undefined, "yes");
  assert.match(v.body.join(" "), /stake key/);
  assert.doesNotMatch(v.actions.join(" "), /8 to 12/);
});
