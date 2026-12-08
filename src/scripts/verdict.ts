// Turns what we know about an address into the words the visitor reads. No network here.
// The advice follows Justin Drake's posts of 3 and 6 December 2026 and the Ethereum
// Foundation's BN254 warning of 6 December: under $10M in assets, no action is currently
// required; whoever holds coins for others should stop exposing keys (a fresh address for every spend) and migrate
// within weeks (Drake: 8 to 12). Applying that to anyone holding more than $10M is this page's
// reading, said as such. Do not panic, do not rush.
import type { Detected, Secret } from "./detect.ts";
import { CHAIN_NAMES, modeFor, type Observation } from "./checks.ts";

export type Answer = "yes" | "no" | "unsure";
export type Tone = "ok" | "bad" | "info";

export const STAKE_QUESTION = "Without asking any explorer: has this stake address ever delegated, voted or withdrawn rewards?";

export interface Verdict {
  tone: Tone;
  flag: string;
  title: string;
  body: string[];
  actions: string[];
  /** One link to a page of this site, under the advice. */
  link?: { text: string; href: string };
  /** Addresses the visitor should check next (a smart contract wallet's owners). */
  next?: string[];
  /** Open the one-question fallback with this verdict. */
  ask?: boolean;
  /** The question to ask, when it is not the default one. */
  question?: string;
  source?: string;
}

const CALM =
  "Justin Drake (not affiliated with Greywick Digital), whose 3 December warning raised the alarm, says that if you hold less than $10M in assets, no action is currently required. Do not panic, do not rush, and do not fall for scams.";
const BIG =
  "If you hold coins for other people, Drake's advice is to stop exposing keys, by using a fresh address for every spend, and to migrate within weeks (he suggests 8 to 12). If you hold more than $10M yourself, the same plan is our reading of his advice, since he says the largest holdings are most at risk.";
const SCAM = "Nobody needs your recovery phrase to protect your coins. Any site, message, letter or person asking for it is stealing. Type it only into your own wallet app, and only to restore it.";
/**
 * The opt-in share that carries the poster's address (after the #, so it never reaches a server).
 * The address is in the post anyway, so the text may say what anyone can check from it.
 */
export function shareAddrText(v: Verdict): string {
  const line = v.flag.endsWith("by design")
    ? "My address shows its public key by design."
    : v.flag.startsWith("Exposed")
    ? "My address has an exposed public key, like most wallets that have ever sent a payment."
    : v.flag === "Post-quantum"
    ? "My account is controlled only by post-quantum keys."
    : v.flag.startsWith("Key public")
    ? "My address's public key is on-chain."
    : v.flag === "Not exposed"
      ? "No transaction this page could find has shown my address's public key."
      : "I checked whether my wallet's public key is already on-chain.";
  return `${line} See mine, or check yours:`;
}

// The default share for a result with no card (src/lib/cards.ts): an answer, an open question, a contract.
export const SHARE_TEXT = "I checked whether my wallet's public key is already on-chain. Free, runs in your browser, never asks for a recovery phrase, and Greywick Digital never sees your address. Check yours:";

const CURVE: Partial<Record<Detected["chain"], string>> = {
  btc: "secp256k1", ltc: "secp256k1", doge: "secp256k1", bch: "secp256k1", zec: "secp256k1",
  evm: "secp256k1", tron: "secp256k1", xrp: "secp256k1", "cro-pos": "secp256k1", "avax-xp": "secp256k1",
  sol: "Ed25519", xlm: "Ed25519", ton: "Ed25519", ada: "Ed25519", sui: "Ed25519",
  tao: "sr25519", xmr: "Ed25519",
};

const PQ_LINE = "ML-DSA-65 (NIST FIPS 204) is a lattice-based signature scheme, not an elliptic curve, so the attack in the 3 December warning does not apply to it.";
const NEAR_SWITCH =
  "NEAR already accepts post-quantum ML-DSA-65 keys. If you want to, an account can switch to one without moving its funds: add the new full-access key in a wallet that supports it, then remove the old keys in a later transaction that the new key signs. Never delete the account itself. There is no rush.";

const NEAR_INTENTS = "Tokens it holds inside NEAR Intents (near.com) follow the keys registered there, which this page does not read.";

const NOT_NAMED = (curve: string) =>
  `The 3 December warning named secp256k1 (the curve behind Bitcoin and Ethereum signatures) and the pairing curves BN254 and BLS12-381. ${curve} was not named. Whether a better attack on one elliptic curve carries over to another is not known, because nobody has published the attack. ${curve.replace(/ \(.*/, "")} is built on an elliptic curve too, which a large enough quantum computer could break.`;

// What a green result covers: this address, on the chain (or the two Bitcoin chains) looked up or
// answered for. A signature with the same key for another coin makes it public too. An 0x lookup's
// own note already names the EVM chains it checked and warns about the rest.
function scope(d: Detected, obs?: Observation): string[] {
  if (d.chain === "evm" && obs) return [];
  const name = CHAIN_NAMES[d.chain];
  const where = !obs
    ? d.chain === "evm"
      ? "Your answer covers this address. Its key is the same on every EVM chain, so a transaction on any of them reveals it."
      : `Your answer covers this address on ${name} only.`
    : `This page checked this address on ${name}${obs.alsoOn ? ` and ${CHAIN_NAMES[obs.alsoOn]}` : ""} only.`;
  const elsewhere = d.chain === "tron" ? "imported into an Ethereum wallet, where it has a 0x address" : "imported into a wallet for that coin";
  return [`${where} If the same private key was also used for another coin (${elsewhere}, say), a signature there carries the public key or lets anyone work it out, and this page does not look there.`];
}

// A signature shows the key whoever puts it on-chain: the address itself need not send anything.
function leaks(d: Detected): string {
  const xpub = "So can an extended public key (xpub) shared with an app.";
  return d.chain === "evm" || d.chain === "tron"
    ? `A signature can show its key without any transaction from it: a permit, a gasless order or a multisig approval that someone else put on-chain, an intent signed with near.com or another NEAR Intents app (some are published on NEAR), or a message you signed and shared. ${xpub}`
    : ["btc", "ltc", "doge", "bch", "zec"].includes(d.chain)
      ? `A signature can show its key without a spend from this address: a multisig it co-signs for, once that spends, or a message you signed and shared. ${xpub}`
      : `A signature can show its key without a transaction from it: a signature for another account, or a message you signed and shared. ${xpub}${
          // NEAR Intents names a TON wallet by its public key.
          d.chain === "ton" ? " If you used this wallet with near.com or another NEAR Intents app, its public key is on NEAR, which names a TON wallet by its key." : ""
        }`;
}

function moveAdvice(d: Detected, xrplKey?: Observation["xrplKey"]): string {
  switch (d.chain) {
    case "btc":
      return "When you next move these coins, send them to a new native SegWit address (bc1q) in your own wallet, not a Taproot one (bc1p), and do not reuse this address. A bc1q address keeps its key hidden until it spends.";
    case "ltc":
      return "When you next move these coins, send them to a new ltc1q address in your own wallet and do not reuse this one.";
    case "doge":
    case "bch":
    case "zec":
      return "When you next move these coins, send them to a new address in your own wallet and do not reuse this one.";
    case "xrp":
      // The advice fits the key that is exposed: the master key, the regular key, signers or a delegate.
      return `An XRP Ledger account can ${
        xrplKey === "regular" ? "replace its regular key with a new one that has never signed"
        : xrplKey === "signers" ? "replace the secp256k1 keys in its signer list with keys that have never signed"
        : xrplKey === "delegate" ? "remove a delegate's permission to sign for it"
        : "switch to a new signing key (a regular key that has never signed) and disable the exposed master key"
      }. Large holders can do that, or move to a new account that has never sent anything.`;
    case "avax-xp":
      return "When you next move these coins, send them to a new X- or P-Chain address in your own wallet and do not reuse this one.";
    case "tron":
      // One AccountPermissionUpdate carries the owner and every active permission. A new account's
      // active permission (id 2) holds the same key and can send TRX and tokens, so the owner alone is not enough.
      return "A TRON account can move control to a new key that has never signed, without moving its funds: one permission update that puts the new key on the owner permission and on every active permission. By default the active permission holds the same key as the owner and can send TRX and tokens, so changing only the owner leaves the exposed key able to move them. The new key becomes public too once it signs. Do it only in a wallet that supports it: a wrong permission can lock the account. Large holders can do that, or move to a new account that has never sent anything.";
    default:
      return "On most account chains the key cannot be changed, and it is public once the account has sent anything. Large holders can move to a new account that has never sent anything and only receive there, until wallets offer signatures that resist this attack.";
  }
}

/** The visitor's way out of a 64-hex warning when the text could be a NEAR implicit account ID. */
export const NEAR_ID_BUTTON = "It is a NEAR account ID, not a private key: look it up";

export function secretVerdict(kind: Secret, nearOffer = false): Verdict {
  const what = kind === "seed" ? "a recovery phrase" : kind === "extended-key" ? "an extended public key (xpub)" : "a private key";
  if (kind === "extended-key")
    return {
      tone: "bad", flag: "Not an address", title: `That looks like ${what}.`,
      body: ["An xpub contains the public keys of every address in that wallet. It is not needed for this check, and it did not leave this page."],
      actions: ["Paste one receiving address from that wallet instead.", "Treat the xpub as private: anyone who has it can see every address and payment in that wallet, and every public key."],
    };
  const v: Verdict = {
    tone: "bad", flag: "Not an address", title: `That looks like ${what}.`,
    body: [
      "Anyone who has it can take your coins. No check, airdrop, migration or support desk ever needs it.",
      "It did not leave this page: the check sends nothing that is not an address, and the field has been cleared.",
    ],
    actions: ["If anyone else could have seen it, move your coins to a new wallet with a new recovery phrase now.", "Then paste one of your receiving addresses here instead.", SCAM],
  };
  if (kind === "hex64") {
    v.body.push(
      nearOffer
        ? "A NEAR implicit account ID looks exactly the same. A NEAR wallet shows it as the account ID; a wallet shows a private key only after you ask it to reveal or export it. If you pasted the account ID, press the button below: it sends the ID from your browser to rpc.mainnet.fastnear.com, which sees your IP address and reads the account's keys. If you are not sure which it is, do not press it."
        : "A NEAR implicit account ID looks exactly the same. If that is what you pasted: the ID is the Ed25519 public key the account started with, so that key is public. This one cannot be looked up: a NEAR account ID that a key can control is in lower case and spells out a valid Ed25519 key, and this text does not.",
      "The 64-hex ID NEAR Intents (near.com) uses for a Solana, TON or Stellar wallet looks the same: it is that wallet's Ed25519 public key, public on NEAR once the account is used. Paste the wallet's own address instead.",
    );
    v.actions[0] = "If it is a private key and anyone else could have seen it, move your coins to a new wallet with a new recovery phrase now.";
  }
  return v;
}

/**
 * `asked` is the lookup that raised the question being answered: an answer keeps what it learned
 * (a Hyperliquid API wallet's main account, for one).
 */
export function verdictFor(d: Detected, obs: Observation | undefined, answer?: Answer, asked?: Observation): Verdict {
  const name = CHAIN_NAMES[d.chain];
  const curve = obs?.curve ?? CURVE[d.chain];
  const named = curve === "secp256k1";
  const mode = modeFor(d);
  const source = obs?.source || (answer ? "Worked out from your answer. Nothing was looked up." : "Worked out on this page. Nothing was looked up.");

  // ---- special cases first
  if (d.chain === "canton")
    return {
      tone: "info", flag: "Not public", title: "Canton keys are not published to the whole internet.",
      body: [
        "A Canton party ID ends in the fingerprint of its namespace key. The keys themselves are in topology transactions that every member of the synchronizer can read, but no public explorer shows them.",
        "Most Canton keys are Ed25519 or P-256, and a node may choose secp256k1, the curve the 3 December warning named. All three are elliptic curves that a large enough quantum computer could break.",
      ],
      actions: ["Ask your validator or wallet provider which key type your party uses and how they would rotate it.", CALM],
      link: { text: "See our post-quantum PoC", href: "/canton-pq" },
      source
    };
  if (d.chain === "zec" && mode === "special")
    return {
      tone: "info", flag: "Shielded", title: "Shielded Zcash addresses never put a spending key on-chain.",
      body: [
        "Shielded transactions hide the sender, receiver and amount, so there is no history to check. Solving the key in a shielded address would expose your incoming payments, not let anyone spend them.",
        ...(d.kind === "unified"
          ? ["A unified address can also carry a transparent receiver. If your wallet shows a transparent address (t1...) for this account, check that one: transparent coins reveal their key when they are spent."]
          : []),
        "The pool-wide risk is different. Sapling proofs rely on BLS12-381, which the 3 December warning called more exposed: a forged proof could create coins that were never deposited. Zcash's turnstile, which tracks the value in each pool, limits what could leave it. Orchard, the newest pool, uses Halo 2 on curves with no pairing.",
      ],
      actions: ["Follow the Zcash Foundation and Electric Coin Company for any advice to move between pools.", CALM],
      source
    };
  if (mode === "special")
    return {
      tone: "info", flag: "Not checked", title: "This address type holds no key we can check.",
      body: ["It is a valid address of a kind wallets rarely use (a future SegWit version or a keyless anchor output)."],
      actions: [CALM], source,
    };

  // ---- a Solana address off the Ed25519 curve: a program's, with no private key
  if (d.chain === "sol" && d.kind === "program")
    return {
      tone: "info", flag: "No key", title: "No private key exists for this address.",
      body: [
        "It is not on the Ed25519 curve, so it is not a wallet's public key. If it is in use, it belongs to a program (a multisig vault, a token account or another program-derived address), and only that program can move what it holds.",
        // About half of all 32-byte strings are off the curve, so a typo lands here half the time.
        "Solana addresses have no checksum, and about half of all typos in a wallet address land here. If you meant your own wallet, copy its address again from the wallet.",
      ],
      actions: ["Check the wallet addresses that can make the program move it, such as a multisig's members or a token account's owner: their keys are what matter."],
      source,
    };

  // ---- NEAR: no account has this ID
  if (obs?.missing) return { tone: "info", flag: "No account", title: "NEAR has no account with this ID.", body: obs.notes, actions: [], source };

  // ---- NEAR: only post-quantum keys can move the account
  if (d.chain === "near" && obs?.curve === "ML-DSA-65")
    return {
      tone: "ok", flag: "Post-quantum", title: "This NEAR account is controlled only by post-quantum keys.",
      body: [...obs.notes, PQ_LINE, NEAR_INTENTS],
      actions: ["Keep it that way: an Ed25519 or secp256k1 full-access key added later would control the account too.", SCAM],
      source,
    };

  // ---- the address is the key, or the key sits in public state (Hedera, NEAR: in account state)
  const keyState = d.chain === "hbar" || d.chain === "near";
  if (mode === "by-design" || (keyState && (obs?.sent === true || (!obs && !!answer)))) {
    const taproot = d.kind === "p2tr";
    const mweb = d.kind === "mweb";
    const body = taproot
      ? ["A Taproot address (bc1p or ltc1p) is the public key itself, slightly transformed. It is public from the moment you share it, whether or not you have spent."]
      : mweb
        ? ["An MWEB address carries its two public keys inside it, and every MWEB output carries one-time keys. They are all secp256k1, the curve the 3 December warning named."]
        : d.chain === "xmr"
          ? ["Every Monero output carries a one-time public key, and your address contains your public spend and view keys. No new address or subaddress changes that.", NOT_NAMED("Ed25519")]
          : d.chain === "hbar"
            ? [
                ...(obs?.notes ?? []),
                "That is how Hedera works: the key is visible from the day the account is created.",
                ...(obs
                  ? []
                  : ["Your answer does not change that. Only an account created by a payment to an EVM address has no key until it first signs. Press Check to see which key this one uses: ECDSA keys are on the curve the 3 December warning named; Ed25519 keys are on another elliptic curve."]),
              ]
            : d.chain === "near"
              ? [
                  ...(obs?.notes ?? []),
                  "That is how NEAR mainnet accounts work: their Ed25519 and secp256k1 keys are in public state from the day each one is added.",
                  NEAR_INTENTS,
                  ...(obs
                    ? obs.curve === "Ed25519" ? [NOT_NAMED("Ed25519")] : []
                    : ["Your answer does not change that. Press Check to see which kinds of key this account uses: secp256k1 keys are on the curve the 3 December warning named, Ed25519 keys are on another elliptic curve, and ML-DSA-65 keys are post-quantum."]),
                ]
            : [
                d.chain === "tao"
                    ? "A classical (sr25519 or Ed25519) Bittensor wallet with a fixed key has its public key as its address, so it has been public since the wallet was created. A post-quantum (ML-DSA-65 or Falcon) wallet's address is not its key, and neither is a rotating (hashed) wallet's. This page does not tell them apart. Bittensor's own wallet docs explain each kind; never type your seed into a website."
                    : `On ${name} a wallet's address is its public key, so it has been public since the address was created. A new address does not change that.${
                        d.chain === "sol" ? " If this is a token account rather than your wallet, check the wallet that owns it." : ""
                      }`,
                NOT_NAMED(d.chain === "tao" ? "sr25519 (Bittensor's default)" : "Ed25519"),
              ];
    const namedCurve = taproot || mweb || (keyState && obs?.curve === "secp256k1");
    // Hedera and NEAR keys are public, but which curve they use is known only from a lookup that read it.
    const curveUnknown = keyState && !obs?.curve;
    return {
      // One label per color: a public key on the curve the warning named is exposed, by design.
      tone: namedCurve ? "bad" : "info",
      // A Bittensor address is its key only for a classical fixed-key wallet, which the page cannot tell.
      flag: namedCurve ? "Exposed by design" : curveUnknown ? "Public, curve unknown" : d.chain === "tao" ? "Public if classical" : "Public by design",
      title: taproot
        ? "Taproot addresses show their public key."
        : mweb
          ? "MWEB addresses show their public keys."
          : keyState && !obs
            ? d.chain === "hbar" ? "On Hedera, an account's key is usually public from the day it is created." : "On NEAR, an account's keys are usually public from the day it is created."
            : d.chain === "tao"
              ? "A classical Bittensor address is its public key."
              : `On ${name}, your public key is visible by design.`,
      body,
      actions: taproot || mweb
        ? [CALM, BIG, `To hide the key, move the coins to a new native SegWit address (${d.chain === "ltc" ? "ltc1q" : "bc1q"}) in your own wallet when you next transact.`]
        : d.chain === "near"
          ? namedCurve
            ? [CALM, "If you hold coins for other people, Drake's advice is to migrate within weeks (he suggests 8 to 12); on NEAR that means replacing this secp256k1 key. If you hold more than $10M yourself, the same plan is our reading of his advice, since he says the largest holdings are most at risk. A NEAR account can add a new full-access key and then delete the old one, without moving its funds. NEAR also accepts post-quantum ML-DSA-65 keys where your wallet supports them.", SCAM]
            : [CALM, NEAR_SWITCH]
        : [`Watch ${name}'s official channels. If a key upgrade is needed, your wallet will tell you how to move.`, CALM],
      source,
    };
  }

  // ---- a lookup we cannot do from a browser: ask the one question
  if (mode === "question" && !answer)
    return {
      tone: "info", flag: "One question", ask: true,
      question: d.kind === "stake" ? STAKE_QUESTION : undefined,
      title: "This one is answered by you, not an explorer.",
      body: [
        d.chain === "sui"
          ? "A Sui address has the same shape as a private key, so this page never sends it anywhere. If what you pasted is a private key (wallet tools print an Ethereum key the same way), clear it: no site needs it."
          : "Cardano explorers do not yet answer lookups made from a browser, so this page cannot look it up.",
        d.kind === "stake"
          ? "A stake key becomes public the first time it signs a delegation, a vote or a reward withdrawal, which most Cardano holders have done. It controls rewards and delegation, not the ADA at your payment addresses. Answer below."
          : "Its key becomes public the first time it sends anything. Answer below.",
      ],
      actions: [], source: "Nothing was looked up.",
    };

  // ---- a Cardano stake key: it signs for rewards and delegation and holds no ADA
  if (d.kind === "stake" && answer)
    return answer === "unsure"
      ? {
          tone: "info", flag: "Not sure yet", title: "Here is how to find out.",
          body: ["Open your wallet's staking page. If it has ever delegated to a pool, voted or withdrawn rewards, the stake key is public."],
          actions: [CALM], source,
        }
      : {
          tone: "info",
          flag: answer === "yes" ? "Public" : "Not public",
          title: answer === "yes" ? "This stake key is public." : "This stake key has not been published.",
          body: [
            answer === "yes"
              ? "Signing a delegation, vote or reward withdrawal put the stake key on-chain."
              : "It has not signed a delegation, vote or reward withdrawal, so only its hash is on-chain.",
            "A stake key controls rewards and delegation, not the ADA at your payment addresses (addr1...). Each payment address shows its own key once it sends.",
            NOT_NAMED("Ed25519"),
          ],
          actions: [`Watch ${name}'s official channels. If a key upgrade is needed, your wallet will tell you how to move.`, CALM],
          source,
        };

  // ---- nobody holds a key
  if (obs?.keyless)
    return obs.controlled || obs.next?.length
      ? {
          tone: "info", flag: "No key of its own", title: "Another account's key controls this one.",
          body: obs.notes,
          actions: [obs.next?.length
            ? "Check the account that runs it: its key is the one that matters."
            : "Check the account that runs it: a vault's page on Hyperliquid names its leader."],
          next: obs.next, source,
        }
      : { tone: "info", flag: "No key", title: d.chain === "near" ? "Nobody holds a full-access key for this account." : "Nobody holds a key for this address.", body: obs.notes, actions: [], source };

  // ---- an answer about a Hyperliquid API wallet: it holds nothing, and its orders are not its own transactions
  if (answer && asked?.apiWallet) {
    const main = "Check the main account: its key controls the funds.";
    const settled = `${asked.source} Settled by your answer.`;
    const open = `${asked.source} Not settled yet.`;
    if (answer === "yes")
      return {
        tone: "bad", flag: "Exposed", title: "From your answer: this API wallet's key is public.",
        body: [
          "Every order it placed carries its signature, and anyone can work out the public key from one.",
          "It holds no funds, but it can trade for the main account until it is revoked.",
          "This is the curve the 3 December warning is about.",
        ],
        actions: [CALM, "If you no longer use it, revoke it in Hyperliquid's API settings, and create a new API wallet when you need one.", main, SCAM],
        next: asked.next, source: settled,
      };
    if (answer === "no")
      return {
        // Some chains did not answer: the key may have sent there, so this is not a clean "no".
        tone: asked.retry ? "info" : "ok", flag: asked.retry ? "Not sure yet" : "Not exposed",
        title: "From your answer: this API wallet's key is still hidden on Hyperliquid.",
        body: [
          "An API wallet's key shows only once it signs an order or another action.",
          "It holds no funds.",
          ...(asked.retry ? asked.notes.filter((n) => n.startsWith("Nothing sent on")) : []),
          "A key can still show elsewhere: by sending on any EVM chain, or through a permit or other signature that someone else puts on-chain.",
        ],
        actions: asked.retry ? [CALM, main, SCAM] : [main, SCAM], next: asked.next, source: asked.retry ? open : settled,
      };
    return {
      tone: "info", flag: "Not sure yet", ask: true, question: asked.question, title: "Here is how to find out.",
      body: [
        "Its orders do not show as transactions of this address, and Hyperliquid's trade history does not say which API wallet placed an order.",
        "If a bot, script or app ever placed an order or made a transfer with this API wallet, its key is public. If you created it and never used it, it is not.",
      ],
      actions: [CALM], next: asked.next, source: open,
    };
  }

  // ---- smart contract wallet
  if (obs?.contract)
    return {
      tone: "info",
      flag: obs.contract.owners.length ? "Smart wallet" : "Contract",
      title: obs.contract.owners.length
        ? "This is a smart contract wallet. Its owners' keys are what matter."
        : d.chain === "near" ? "This NEAR account is run by its contract code." : "This is a smart contract. It has no key of its own.",
      body: obs.notes,
      actions: obs.contract.owners.length
        ? []
        : d.chain === "near"
          ? ["If this is your wallet, ask its provider which keys its contract accepts. A wallet contract may keep its key in its own state, where anyone can read it."]
          : ["If it holds your coins, check the address of each key that can move them: an owner, signer or admin."],
      next: obs.contract.owners, source,
    };

  const sent = obs ? obs.sent : answer === "yes" ? true : answer === "no" ? false : null;
  const notes = obs?.notes ?? [];
  const curveLine = named
    ? "This is the curve the 3 December warning is about. Most wallets that have ever sent a payment look like this, so you are in large company."
    : curve && curve !== "unknown" ? NOT_NAMED(curve) : "";
  const utxo = ["btc", "ltc", "doge", "bch", "zec"].includes(d.chain);

  if (sent === true) {
    const emptyNow = obs?.holds === false;
    return {
      // One label per color, as on the by-design cards: "Exposed" (red) only for the curve the warning named.
      tone: named ? "bad" : "info",
      flag: `${named ? "Exposed" : curve === "unknown" ? "Public, curve unknown" : "Key public"}${emptyNow ? ", empty" : ""}`,
      title: !obs
        ? "From your answer: this address has revealed its public key."
        : emptyNow ? "This address revealed its key, but it holds nothing now." : "This address has revealed its public key.",
      body: [
        d.chain === "evm"
          ? "It has signed at least once (a transaction or an exchange action), and anyone can work out the public key from a signature. The same key is behind this address on every EVM chain."
          : "It has sent at least once, and that put its public key on the chain for anyone to read.",
        ...notes,
        ...(emptyNow ? ["An empty address is no risk while it stays empty. Your wallet probably moved the rest to a new change address when it spent."] : []),
        curveLine,
      ].filter(Boolean),
      actions: emptyNow
        ? ["Do not send coins to this address again. Use a new receiving address from your wallet.", "Check the addresses that do hold your coins: your wallet's coin or address list shows them.", CALM]
        : named
          ? [CALM, BIG, moveAdvice(d, obs?.xrplKey), SCAM]
          : curve === "unknown"
          ? [CALM, "In your wallet, check which kind of key signs for this account. A secp256k1 key is on the curve the 3 December warning named; an Ed25519 key is on another elliptic curve.", SCAM]
          : [`Watch ${name}'s official channels. If a key upgrade is needed, your wallet will tell you how to move.`, CALM, SCAM],
      next: obs?.next,
      source,
    };
  }

  if (sent === false) {
    const early = d.kind === "p2pkh" && d.chain !== "zec";
    return {
      tone: "ok",
      flag: "Not exposed",
      title: !obs
        ? "From your answer: no transaction from it has revealed its key."
        : early
        ? obs?.unused ? "No history found for this address." : "No spend found for this address."
        : obs?.unused
          ? d.chain === "near" ? "No account exists at this address now." : d.chain === "xrp" ? "This address has never been used as an account." : "This address has never been used, so it has not shown its key."
          : d.chain === "evm" ? "No sent transaction found on the chains we checked." : d.chain === "xrp" ? "No signature by this address found." : "No transaction from this address has shown its key.",
      body: [
        ...(d.chain === "evm"
          ? []
          : d.chain === "near"
          ? obs?.unused ? ["A 0u address is a hash of the account's starting keys, so it shows none of them."] : []
          : [obs?.unused
              ? "Nothing has been sent to or from it yet."
              : early
                ? "It has received but never sent, so no spend from this address has shown its key."
                : d.chain === "xrp"
                  ? "It has received, and no signature by its key was found in its history."
                  : "It has received but never sent, so the chain only shows a hash of its public key."]),
        ...notes,
        // Pay-to-public-key outputs show the key itself and never appear in an address lookup.
        ...(early
          ? [`One exception: coins mined or received ${d.chain === "btc" || d.chain === "bch" ? "in 2009 and 2010" : `in ${name}'s first years`} often sit in a pay-to-public-key output, which shows the key itself and does not appear in an address lookup. If this key held coins that early, treat it as exposed.`]
          : []),
        ...(d.chain === "btc" && ["p2pkh", "p2sh", "p2wpkh", "p2wsh"].includes(d.kind)
          ? ["If this key held coins before November 2018 and you claimed a fork coin from it (Bitcoin Cash, Bitcoin SV, Bitcoin Gold or another), that claim revealed the key: treat it as exposed."]
          : d.chain === "bch"
            ? ["If this key held coins before November 2020 and you claimed a fork coin from it (Bitcoin SV split off in 2018, eCash in 2020), that claim revealed the key: treat it as exposed."]
            : d.chain === "ltc"
              ? ["If this key held litecoin when Litecoin Cash split off (18 February 2018) and you claimed it, that claim revealed the key: treat it as exposed."]
              : []),
        ...scope(d, obs),
        leaks(d),
      ],
      actions: [
        d.chain === "near"
          ? "Its keys become public when the account is set up, by you or by an app that funds it."
          : utxo
          ? "Keep it that way: nothing to do now. When you do spend from it, spend its whole balance in one transaction, so any change goes to a new address and nothing stays behind at a revealed key."
          : "Its key stays hidden on this chain until it sends or signs something. An address that only ever receives keeps it that way.",
        "If your wallet spreads coins over many addresses, check each one that holds coins.",
        SCAM,
      ],
      source,
    };
  }

  if (keyState && obs)
    return {
      tone: "info", flag: "Not sure yet",
      title: obs.retry ? "We could not finish the lookup." : "Public data cannot settle this one.",
      body: [...notes, obs.retry ? "Nothing was stored. Try again in a minute." : `Open the account in a ${name} explorer to see which keys can move its funds.`],
      actions: [CALM], source,
    };

  return {
    tone: "info",
    flag: "Not sure yet",
    ask: true,
    question: obs?.question,
    title: !obs ? "Here is how to find out." : obs.retry ? "We could not finish the lookup." : "Public data cannot settle this one.",
    body: obs
      ? [...notes, obs.retry ? "Nothing was stored. Try again in a minute, or answer the question below instead." : "Answer the question below to settle it."]
      : ["Open the address in your wallet or a block explorer and look for any transaction where it sent coins. One is enough to reveal the key."],
    actions: [CALM],
    next: obs?.next,
    source,
  };
}
