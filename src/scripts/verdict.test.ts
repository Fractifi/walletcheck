// node --test src/scripts/*.test.ts
// The words a visitor reads for the cases where a wrong tone or a missing caveat misleads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verdictFor, secretVerdict } from "./verdict.ts";
import type { Detected } from "./detect.ts";
import { CHAIN_NAMES, type Observation } from "./checks.ts";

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

// ---------------------------------------------------------------- third review

const evmAddr: Detected = { chain: "evm", kind: "account", label: "EVM", address: "0x1111111111111111111111111111111111111111" };
const MASTER = "0x2222222222222222222222222222222222222222";

test("an answered card says it comes from the answer", () => {
  const bc1q: Detected = { chain: "btc", kind: "p2wpkh", label: "BTC", address: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4" };
  assert.equal(verdictFor(bc1q, undefined, "yes").title, "From your answer: this address has revealed its public key.");
  assert.equal(verdictFor(bc1q, undefined, "no").title, "From your answer: no transaction from it has revealed its key.");
});

test("an account run by another account says so, with or without that account's address", () => {
  const run = verdictFor(evmAddr, obs({ sent: false, keyless: true, controlled: true, next: [MASTER] }));
  assert.equal(run.title, "Another account's key controls this one.");
  assert.deepEqual(run.next, [MASTER]);
  const vault = verdictFor(evmAddr, obs({ sent: false, keyless: true, controlled: true }));
  assert.equal(vault.title, "Another account's key controls this one.");
  assert.match(vault.actions.join(" "), /vault's page/);
  assert.equal(verdictFor(evmAddr, obs({ sent: false, keyless: true })).title, "Nobody holds a key for this address.");
});

test("the fork-coin caveat names each chain's own forks", () => {
  const line = (d: Detected) => verdictFor(d, obs({ sent: false })).body.join(" ");
  assert.match(line(btc), /November 2018/);
  assert.match(line({ ...btc, chain: "bch" }), /November 2020/);
  assert.match(line({ chain: "ltc", kind: "p2wpkh", label: "LTC", address: "ltc1q..." }), /Litecoin Cash/);
  assert.match(line({ chain: "btc", kind: "p2wsh", label: "BTC", address: "bc1q..." }), /November 2018/);
  assert.doesNotMatch(line({ chain: "doge", kind: "p2pkh", label: "DOGE", address: "D..." }), /fork coin|Litecoin Cash/);
});

test("a Hedera account's keys are public whatever the answer, and the pill names no curve until a lookup reads it", () => {
  const hbar: Detected = { chain: "hbar", kind: "account", label: "HBAR", address: "0.0.1234567" };
  for (const a of ["yes", "no", "unsure"] as const) {
    const v = verdictFor(hbar, undefined, a);
    assert.equal(v.flag, "Public, curve unknown", a);
    assert.notEqual(v.tone, "ok", a);
  }
  // A key list this page cannot read: public, curve unknown, never the blue "not named" pill.
  const list = verdictFor(hbar, obs({ sent: true, notes: ["This one uses a key list, and this page cannot tell which curves it relies on."] }));
  assert.deepEqual([list.flag, list.tone], ["Public, curve unknown", "info"]);
  assert.deepEqual([verdictFor(hbar, obs({ sent: true, curve: "secp256k1" })).flag, verdictFor(hbar, obs({ sent: true, curve: "Ed25519" })).flag], ["Exposed by design", "Public by design"]);
});

test("an answer about a Hyperliquid API wallet keeps its main account and fits what it is", () => {
  const asked = obs({ apiWallet: true, next: [MASTER], question: "Has this API wallet ever placed an order?" });
  const yes = verdictFor(evmAddr, undefined, "yes", asked);
  assert.equal(yes.title, "From your answer: this API wallet's key is public.");
  assert.deepEqual(yes.next, [MASTER]);
  assert.match(yes.actions.join(" "), /revoke it/);
  assert.doesNotMatch(yes.actions.join(" "), /move to a new account|fresh addresses/);
  const no = verdictFor(evmAddr, undefined, "no", asked);
  assert.equal(no.tone, "ok");
  assert.deepEqual(no.next, [MASTER]);
  const unsure = verdictFor(evmAddr, undefined, "unsure", asked);
  assert.equal(unsure.ask, true);
  assert.equal(unsure.question, asked.question);
  assert.match(unsure.body.join(" "), /trade history/);
  assert.doesNotMatch(unsure.body.join(" "), /block explorer/);
});

test("the opt-in address share says what the card says, and nothing stronger", async () => {
  const { shareAddrText } = await import("./verdict.ts");
  const card = (flag: string) => ({ tone: "info", flag, title: "", body: [], actions: [] }) as Parameters<typeof shareAddrText>[0];
  assert.match(shareAddrText(card("Exposed")), /^My address has an exposed public key/);
  assert.match(shareAddrText(card("Exposed, empty")), /^My address has an exposed public key/);
  assert.match(shareAddrText(card("Not exposed")), /^No transaction this page could find has shown my address's public key\./);
  assert.match(shareAddrText(card("Public by design")), /^My address shows its public key by design\./);
  assert.match(shareAddrText(card("Exposed by design")), /^My address shows its public key by design\./);
  for (const f of ["Not sure yet", "Smart wallet", "No key", "One question"])
    assert.match(shareAddrText(card(f)), /^I checked whether my wallet's public key is already on-chain\./, f);
});

test("API-wallet answers: a gap in the lookup is not a clean no, and the cards name their source", () => {
  const asked = obs({ apiWallet: true, next: [MASTER], source: "Looked up just now on publicnode.com and api.hyperliquid.xyz, from your browser." });
  const no = verdictFor(evmAddr, undefined, "no", asked);
  assert.equal(no.tone, "ok");
  assert.match(no.body.join(" "), /show elsewhere: by sending on any EVM chain, or through a permit/);
  assert.match(no.source ?? "", /api\.hyperliquid\.xyz.*Settled by your answer\./);
  const gap = obs({ ...asked, retry: true, notes: ["Nothing sent on the 11 chains that answered, but Arbitrum One did not answer, so we cannot tell yet."] });
  const noGap = verdictFor(evmAddr, undefined, "no", gap);
  assert.equal(noGap.tone, "info");
  assert.equal(noGap.flag, "Not sure yet");
  assert.match(noGap.source ?? "", /Not settled yet\./);
  assert.match(noGap.body.join(" "), /Arbitrum One did not answer/);
  assert.match(verdictFor(evmAddr, undefined, "unsure", asked).body.join(" "), /bot, script or app/);
  for (const a of ["yes", "no"] as const) assert.match(verdictFor(evmAddr, undefined, a, asked).source ?? "", /Settled by your answer\./, a);
  assert.match(verdictFor(evmAddr, undefined, "unsure", asked).source ?? "", /Not settled yet\./);
});

test("an answered Hedera card hedges its title; Litecoin Cash names its split date", () => {
  const hbar: Detected = { chain: "hbar", kind: "account", label: "HBAR", address: "0.0.1234567" };
  assert.match(verdictFor(hbar, undefined, "no").title, /usually public/);
  assert.equal(verdictFor(hbar, obs({ sent: true, curve: "ed25519" })).title, "On Hedera, your public key is visible by design.");
  assert.match(verdictFor({ chain: "ltc", kind: "p2wpkh", label: "LTC", address: "ltc1q..." }, obs({ sent: false })).body.join(" "), /18 February 2018/);
});

test("the advice quoted on every card says its author is not affiliated with Greywick Digital", () => {
  const v = verdictFor(btc, obs({ sent: true }));
  assert.match(v.actions.join(" "), /Justin Drake \(not affiliated with Greywick Digital\)/);
});

test("one label per color: a by-design key on the named curve reads 'Exposed by design', others 'Public by design'", () => {
  const taproot: Detected = { chain: "btc", kind: "p2tr", label: "BTC", address: "bc1p..." };
  const sol: Detected = { chain: "sol", kind: "account", label: "SOL", address: "7xKX..." };
  const t = verdictFor(taproot, undefined), s = verdictFor(sol, undefined);
  assert.deepEqual([t.tone, t.flag], ["bad", "Exposed by design"]);
  assert.deepEqual([s.tone, s.flag], ["info", "Public by design"]);
});

const nearD: Detected = { chain: "near", kind: "named", label: "NEAR", address: "alice.near" };

test("NEAR: a secp256k1 full-access key is exposed by design, Ed25519 public by design, ML-DSA-65 post-quantum", () => {
  const secp = verdictFor(nearD, obs({ sent: true, curve: "secp256k1" }));
  assert.deepEqual([secp.tone, secp.flag], ["bad", "Exposed by design"]);
  assert.match(secp.actions.join(" "), /delete the old one/);
  const ed = verdictFor(nearD, obs({ sent: true, curve: "Ed25519" }));
  assert.deepEqual([ed.tone, ed.flag], ["info", "Public by design"]);
  assert.match(ed.body.join(" "), /Ed25519 was not named/);
  assert.match(ed.body.join(" "), /Ed25519 is built on an elliptic curve too, which a large enough quantum computer could break/);
  assert.match(ed.actions.join(" "), /post-quantum ML-DSA-65/);
  const pq = verdictFor(nearD, obs({ sent: true, curve: "ML-DSA-65" }));
  assert.deepEqual([pq.tone, pq.flag], ["ok", "Post-quantum"]);
  assert.doesNotMatch(pq.body.join(" "), /was not named/);
  assert.match(pq.body.join(" "), /NEAR Intents/);
});

test("NEAR: an answer without a lookup keeps the keys-in-state card, hedged, with no curve on the pill", () => {
  for (const a of ["yes", "no", "unsure"] as const) {
    const v = verdictFor(nearD, undefined, a);
    assert.equal(v.flag, "Public, curve unknown", a);
    assert.notEqual(v.tone, "ok", a);
    assert.match(v.title, /usually public/, a);
  }
});

test("NEAR: no account, and no full-access key, say so plainly", () => {
  const m = verdictFor(nearD, obs({ missing: true, notes: ["Check the name."] }));
  assert.deepEqual([m.flag, m.ask], ["No account", undefined]);
  assert.equal(verdictFor(nearD, obs({ sent: false, keyless: true })).title, "Nobody holds a full-access key for this account.");
});

test("a 64-hex string: the NEAR line offers the lookup only when the text could be an account ID, and says where it goes", () => {
  const no = secretVerdict("hex64");
  assert.match(no.body.join(" "), /Ed25519 public key the account started with/);
  assert.match(no.body.join(" "), /This one cannot be looked up/);
  assert.doesNotMatch(no.body.join(" "), /button/);
  const offer = secretVerdict("hex64", true);
  assert.match(offer.body.join(" "), /press the button below: it sends the ID from your browser to rpc\.mainnet\.fastnear\.com, which sees your IP address/);
  assert.match(offer.body.join(" "), /a wallet shows a private key only after you ask it to reveal or export it/);
  assert.match(offer.body.join(" "), /If you are not sure which it is, do not press it/);
  assert.equal(offer.flag, "Not an address");
});

test("NEAR: a contract account's card never says it has no key, and its action fits NEAR", () => {
  const c = verdictFor(nearD, obs({ sent: null, contract: { owners: [] }, notes: ["This account's only full-access keys (the keys that can move its funds) are ML-DSA-65, a post-quantum scheme."] }));
  assert.equal(c.flag, "Contract");
  assert.doesNotMatch(c.title, /no key/);
  assert.doesNotMatch(c.actions.join(" "), /owner, signer or admin/);
});

test("NEAR and Hedera: a lookup that cannot decide offers no question, which could not settle a curve", () => {
  const hbarD: Detected = { chain: "hbar", kind: "account", label: "HBAR", address: "0.0.1234567" };
  for (const [d, o] of [[nearD, obs({ sent: null, retry: true })], [nearD, obs({ sent: null, notes: ["It has more access keys than this page reads."] })], [hbarD, obs({ sent: null, retry: true })]] as const) {
    const v = verdictFor(d, o);
    assert.equal(v.flag, "Not sure yet");
    assert.ok(!v.ask);
  }
});

test("NEAR 0u: no account now, and its keys become public when it is set up, not when it first signs", () => {
  const u: Detected = { chain: "near", kind: "universal", label: "NEAR", address: "0u" + "a".repeat(51) + "g" };
  const unused = verdictFor(u, obs({ sent: false, unused: true }));
  assert.equal(unused.title, "No account exists at this address now.");
  assert.match(unused.actions.join(" "), /become public when the account is set up/);
  assert.doesNotMatch(unused.actions.join(" "), /until it sends or signs/);
});

test("XRPL: a key of unknown curve is public but neither red nor 'not named'", () => {
  const xrp: Detected = { chain: "xrp", kind: "account", label: "XRP", address: "rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh" };
  const v = verdictFor(xrp, obs({ sent: true, curve: "unknown" }));
  assert.deepEqual([v.flag, v.tone], ["Public, curve unknown", "info"]);
  assert.doesNotMatch(v.body.join(" "), /curve the 3 December warning is about|was not named/);
  // No advice to replace a key whose curve is not known, or a master key known to be Ed25519.
  assert.doesNotMatch(v.actions.join(" "), /disable the exposed master key|regular key\)/);
  assert.match(v.actions.join(" "), /check which kind of key signs for this account/);
  // A key that signs only for other accounts leaves no history: XRPL's green titles do not say the key is off-chain.
  for (const o of [obs({ sent: false, unused: true }), obs({ sent: false })]) {
    const g = verdictFor(xrp, o);
    assert.doesNotMatch(g.title, /not on-chain|No public key on-chain/);
    assert.doesNotMatch(g.body.join(" "), /only shows a hash of its public key/);
  }
});

test("XRPL: the advice fits the exposed key", () => {
  const xrp: Detected = { chain: "xrp", kind: "account", label: "XRP", address: "rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh" };
  const advice = (xrplKey?: Observation["xrplKey"]) => verdictFor(xrp, obs({ sent: true, xrplKey })).actions.join(" ");
  assert.match(advice(), /disable the exposed master key/);
  assert.match(advice("master"), /disable the exposed master key/);
  assert.match(advice("regular"), /replace its regular key/);
  assert.match(advice("signers"), /signer list/);
  assert.match(advice("delegate"), /delegate's permission/);
  for (const k of ["regular", "signers", "delegate"] as const) assert.doesNotMatch(advice(k), /master key/);
});

test("Hedera: a contract key is the Contract result, with no card", () => {
  const hbar: Detected = { chain: "hbar", kind: "account", label: "HBAR", address: "0.0.3045981" };
  const v = verdictFor(hbar, obs({ sent: null, contract: { owners: [] } }));
  assert.equal(v.flag, "Contract");
  assert.doesNotMatch(v.title, /public key/);
});

test("a green result for an address says what it covers: this address, on the chain looked up or answered for", () => {
  let green = 0;
  for (const chain of Object.keys(CHAIN_NAMES) as Detected["chain"][]) {
    const d = { chain, kind: "account", label: chain, address: "x" } as Detected;
    for (const [o, answer] of [[obs({ sent: false }), undefined], [obs({ sent: false, unused: true }), undefined], [undefined, "no"]] as const) {
      const v = verdictFor(d, o, answer);
      if (v.flag !== "Not exposed") continue;
      green++;
      const lines = v.body.filter((b) => / covers this address| checked this address on /.test(b));
      if (chain === "evm" && o) { assert.equal(lines.length, 0, "an 0x lookup's own note names its chains"); continue; }
      assert.equal(lines.length, 1, `${chain} ${answer ?? "lookup"}`);
      const [line] = lines;
      if (!o) assert.doesNotMatch(line, /checked/, `${chain}: an answer is not a check`);
      else assert.match(line, new RegExp(`checked this address on ${CHAIN_NAMES[chain]} only`));
      if (chain !== "evm" || o) assert.match(line, /carries the public key or lets anyone work it out/);
    }
  }
  assert.ok(green >= 30, `only ${green} green cases`);
  // Both Bitcoin chains, when the lookup checked both.
  const btc = { chain: "btc", kind: "p2wpkh", label: "BTC", address: "bc1q" } as Detected;
  assert.match(verdictFor(btc, obs({ sent: false, alsoOn: "bch" })).body.join(" "), /on Bitcoin and Bitcoin Cash only/);
  const bch = { chain: "bch", kind: "p2pkh", label: "BCH", address: "bitcoincash:q" } as Detected;
  assert.match(verdictFor(bch, obs({ sent: false, alsoOn: "btc" })).body.join(" "), /on Bitcoin Cash and Bitcoin only/);
  // An 0x answer: the same key on every EVM chain.
  const evm = { chain: "evm", kind: "account", label: "EVM", address: "0x" } as Detected;
  assert.match(verdictFor(evm, undefined, "no").body.join(" "), /same on every EVM chain/);
});

test("research fixes of 8 December: keys shown by others' transactions, program addresses, TRON permissions, Bittensor and near.com IDs", () => {
  const at = (chain: Detected["chain"], kind = "account") => ({ chain, kind, label: chain, address: "x" }) as Detected;
  // A green result names the signatures someone else can put on-chain.
  assert.match(verdictFor(at("evm"), obs({ sent: false })).body.join(" "), /a permit, a gasless order or a multisig approval that someone else put on-chain/);
  assert.match(verdictFor(at("btc", "p2wpkh"), obs({ sent: false })).body.join(" "), /a multisig it co-signs for, once that spends/);
  // Titles say what this address has shown, not that the key is nowhere on-chain.
  assert.equal(verdictFor(at("ton"), obs({ sent: false })).title, "No transaction from this address has shown its key.");
  assert.equal(verdictFor(at("btc", "p2wpkh"), obs({ sent: false, unused: true })).title, "This address has never been used, so it has not shown its key.");
  // NEAR Intents on every 0x and TRON green, from a lookup or an answer; a TON wallet's near.com ID is its key.
  for (const c of ["evm", "tron"] as const)
    for (const [o, a] of [[obs({ sent: false }), undefined], [undefined, "no"]] as const)
      assert.match(verdictFor(at(c), o, a).body.join(" "), /an intent signed with near\.com or another NEAR Intents app/, `${c} ${a ?? "lookup"}`);
  assert.match(verdictFor(at("ton"), obs({ sent: false })).body.join(" "), /used this wallet with near\.com .* its public key is on NEAR/);
  assert.match(verdictFor(at("tron"), obs({ sent: false })).body.join(" "), /imported into an Ethereum wallet, where it has a 0x address/);
  // No key exists for a Solana program address.
  const pda = verdictFor(at("sol", "program"), undefined);
  assert.equal(pda.flag, "No key");
  assert.doesNotMatch(pda.title + pda.body.join(" "), /public key is visible|is its public key/);
  assert.match(pda.body.join(" "), /no checksum, and about half of all typos in a wallet address land here/);
  assert.equal(verdictFor(at("sol"), undefined).flag, "Public by design");
  // A TRON key can be replaced without moving funds.
  // The active permission holds the same key by default and can send TRX and tokens.
  assert.match(verdictFor(at("tron"), obs({ sent: true })).actions.join(" "), /on the owner permission and on every active permission/);
  // Bittensor: only a classical fixed-key address is its key, and the page cannot tell which it has.
  const tao = verdictFor(at("tao", "ss58"), undefined);
  assert.deepEqual([tao.flag, tao.title], ["Public if classical", "A classical Bittensor address is its public key."]);
  assert.match(tao.body.join(" "), /post-quantum \(ML-DSA-65 or Falcon\) wallet's address is not its key, and neither is a rotating/);
  // A near.com ID for a Solana or TON wallet is hex too.
  const hex64 = secretVerdict("hex64");
  assert.match(hex64.body.join(" "), /NEAR Intents \(near\.com\) uses for a Solana, TON or Stellar wallet/);
  assert.match(hex64.actions[0], /^If it is a private key and anyone else could have seen it/);
  assert.match(secretVerdict("private-key").actions[0], /^If anyone else could have seen it/);
  // Drake advised those holding coins for others; the line for large holders says it is this page's reading.
  const red = verdictFor(at("evm"), obs({ sent: true })).actions.join(" ");
  assert.match(red, /If you hold coins for other people, Drake's advice/);
  assert.match(red, /our reading of his advice/);
  // The same on the NEAR secp256k1 card.
  const nearSecp = verdictFor(at("near", "named"), obs({ sent: true, curve: "secp256k1" })).actions.join(" ");
  assert.match(nearSecp, /our reading of his advice/);
  assert.doesNotMatch(nearSecp, /more than \$10M, or hold coins for other people/);
});
