// Result cards: one share page and preview image per coin and result, built ahead of time.
// A post that uses one says which coin and what the check found, never the address: the page is
// /r/<slug>, the image /assets/cards/<slug>.png (render: node scripts/cards.mjs).
import type { ChainId } from "../scripts/detect.ts";

export type Status = "exposed" | "key-public" | "hidden" | "exposed-by-design" | "public-by-design" | "post-quantum";

/** The name a person would say: "my Ethereum wallet", not "my Ethereum and EVM chains wallet". */
const COIN: Record<ChainId, string> = {
  btc: "Bitcoin", ltc: "Litecoin", doge: "Dogecoin", bch: "Bitcoin Cash", zec: "Zcash", evm: "Ethereum",
  tron: "TRON", xrp: "XRP", sol: "Solana", xlm: "Stellar", near: "NEAR", sui: "Sui", ton: "TON",
  ada: "Cardano", hbar: "Hedera", tao: "Bittensor or Substrate", xmr: "Monero", canton: "Canton",
  "avax-xp": "Avalanche", "cro-pos": "Cronos",
};

/** The results each chain can show a share for (src/scripts/cards.test.ts sweeps the cards to keep this whole). */
const REACH: Partial<Record<ChainId, Status[]>> = {
  btc: ["exposed", "hidden", "exposed-by-design"],
  ltc: ["exposed", "hidden", "exposed-by-design"],
  doge: ["exposed", "hidden"], bch: ["exposed", "hidden"], zec: ["exposed", "hidden"],
  evm: ["exposed", "hidden"], tron: ["exposed", "hidden"], "avax-xp": ["exposed", "hidden"], "cro-pos": ["exposed", "hidden"],
  xrp: ["exposed", "key-public", "hidden"],
  ton: ["key-public", "hidden"],
  hbar: ["exposed-by-design", "public-by-design", "hidden"],
  near: ["exposed-by-design", "public-by-design", "hidden", "post-quantum"],
  sol: ["public-by-design"], xlm: ["public-by-design"], xmr: ["public-by-design"],
};

export interface Card {
  slug: string;
  coin: string;
  status: Status;
  /** The pill, worded and colored as on the result card. */
  flag: string;
  tone: "bad" | "ok" | "info";
  /** "My Bitcoin address:", "My Ethereum wallet:" */
  who: string;
  /** "no public key found on-chain" */
  what: string;
  sub: string;
  /** The post's text, before the link. */
  post: string;
}

const WHAT: Record<Status, Pick<Card, "flag" | "tone" | "what" | "sub">> = {
  exposed: {
    flag: "Exposed", tone: "bad", what: "public key already on-chain",
    sub: "Like most wallets that have ever sent a payment. No attack has been shown in public.",
  },
  "key-public": {
    flag: "Key public", tone: "info", what: "public key on-chain",
    sub: "Not secp256k1, the curve the 3 December warning named, but still an elliptic curve.",
  },
  hidden: {
    flag: "Not exposed", tone: "ok", what: "no public key found on-chain",
    sub: "A key stays hidden until its address first sends or signs.",
  },
  "exposed-by-design": {
    flag: "Exposed by design", tone: "bad", what: "public key shown by design",
    sub: "On the curve the 3 December warning named. No attack has been shown in public.",
  },
  "public-by-design": {
    flag: "Public by design", tone: "info", what: "public key shown by design",
    sub: "Not secp256k1, the curve the 3 December warning named, but still an elliptic curve.",
  },
  "post-quantum": {
    flag: "Post-quantum", tone: "ok", what: "controlled only by post-quantum keys",
    sub: "ML-DSA-65, a lattice scheme: the 3 December warning does not apply to it.",
  },
};

// On these chains a check covers one address of a wallet that uses many: the card says "address".
const UTXO = new Set<ChainId>(["btc", "ltc", "doge", "bch", "zec", "avax-xp"]);

function card(chain: ChainId, status: Status): Card {
  const coin = COIN[chain];
  const who = `My ${coin} ${UTXO.has(chain) ? "address" : chain === "hbar" || chain === "near" ? "account" : "wallet"}:`;
  const w = { ...WHAT[status] };
  if (status === "hidden" && UTXO.has(chain)) w.sub = "One address checked. A wallet uses many.";
  // NEAR reaches "hidden" only through a 0u address, whose keys are published when it is set up.
  if (status === "hidden" && chain === "near") w.sub = "Its keys become public when the account is set up.";
  const why = status === "exposed" ? ", like most wallets that have ever sent a payment" : "";
  return { slug: `${chain}-${status}`, coin, status, who, ...w, post: `${who} ${w.what}${why}. Check yours, free and in your browser:` };
}

/** The result pills that say something plain about the key, and their card: the only results a share
 * may carry. An empty address ("Exposed, empty") is no risk while it stays empty, so it has none. */
const STATUS_OF = new Map<string, Status>([
  ["Exposed", "exposed"], ["Key public", "key-public"], ["Not exposed", "hidden"],
  ["Exposed by design", "exposed-by-design"], ["Public by design", "public-by-design"], ["Post-quantum", "post-quantum"],
]);
export const PLAIN = { test: (flag: string) => STATUS_OF.has(flag) };

/** The chains a share can produce a link for: a link to any other kind is not one of ours. */
export const CARD_CHAINS = new Set(Object.keys(REACH) as ChainId[]);

/** The text an image shows: what scripts/cards.mjs renders and the manifest hashes. */
export const cardText = (c: Card) => ({ who: c.who, what: c.what, flag: c.flag, tone: c.tone, sub: c.sub });

export const CARDS: Card[] = (Object.entries(REACH) as [ChainId, Status[]][]).flatMap(([chain, ss]) => ss.map((s) => card(chain, s)));

const BY_SLUG = new Map(CARDS.map((c) => [c.slug, c]));

/** The card for a result, or undefined when the result has none (answered, unsure, a contract...). */
export function cardFor(chain: ChainId, flag: string): Card | undefined {
  const status = STATUS_OF.get(flag);
  return status && BY_SLUG.get(`${chain}-${status}`);
}
