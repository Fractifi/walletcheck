// Every block explorer the wallet check can contact, and how it reads each answer.
// The rules come from the research on 7 December 2026 (each endpoint tested from a browser
// origin, keyless; NEAR on 8 December 2026). vercel.json's Content-Security-Policy lists exactly
// the hosts named here (src/scripts/csp.test.ts checks): add one in both places.
import type { ChainId, Detected } from "./detect.ts";
import { base58check, base58checkEncode, base58Decode, cashaddrDecode, hex, ripemd160, segwitDecode, segwitEncode, sha256, XRP_ALPHABET } from "./encoding.ts";
import { getJson, postJson, LookupError } from "./net.ts";

export const CHAIN_NAMES: Record<ChainId, string> = {
  btc: "Bitcoin", ltc: "Litecoin", doge: "Dogecoin", bch: "Bitcoin Cash", zec: "Zcash",
  evm: "Ethereum and EVM chains", tron: "TRON", xrp: "XRP Ledger", sol: "Solana", xlm: "Stellar",
  near: "NEAR", sui: "Sui", ton: "TON", ada: "Cardano", hbar: "Hedera", tao: "Bittensor",
  xmr: "Monero", canton: "Canton Network", "avax-xp": "Avalanche X/P-Chain", "cro-pos": "Cronos POS chain",
};

export interface Observation {
  /** true: a key was revealed. false: no sign of it. null: could not tell. */
  sent: boolean | null;
  /** UTXO chains: whether coins are still at the address (we never show amounts). */
  holds?: boolean;
  /** The address has never appeared on-chain at all. */
  unused?: boolean;
  /** The address is a smart contract: it has no key of its own. */
  contract?: { owners: string[] };
  /** Extra sentences for the result card. */
  notes: string[];
  /** "Looked up on mempool.space just now." */
  source: string;
  /** The curve the account was seen to use, where the chain allows more than one. */
  curve?: string;
  /** A lookup failed part-way: asking again may settle it. */
  retry?: boolean;
  /** Nobody holds a key for this address (a burn, system or pool account). */
  keyless?: boolean;
  /** Addresses whose keys control this one, to check next. */
  next?: string[];
  /** The question to ask when public data cannot settle it. */
  question?: string;
  /** Hyperliquid API wallet: it holds nothing, and its orders are not transactions of its own. */
  apiWallet?: boolean;
  /** Another account's key controls this one (a Hyperliquid vault or sub-account). */
  controlled?: boolean;
  /** No account has this ID (NEAR): a typo, or a name nobody has created. */
  missing?: boolean;
  /** The same key was also looked up on this chain (Bitcoin and Bitcoin Cash share keys from before their split). */
  alsoOn?: ChainId;
  /** XRPL: which key that can sign for the account is on secp256k1 (or, unread, XRPL's default). */
  xrplKey?: "master" | "regular" | "signers" | "delegate";
}

export type Mode = "lookup" | "by-design" | "question" | "special";

/** What happens on "Check": a lookup, a fixed answer, or the one-question fallback. */
export function modeFor(d: Detected): Mode {
  if (d.kind === "p2tr" || d.kind === "mweb") return "by-design";
  if (d.kind.startsWith("witness-v")) return "special";
  if (d.chain === "zec" && (d.kind === "sapling" || d.kind === "unified")) return "special";
  switch (d.chain) {
    case "sol": case "xlm": case "tao": case "xmr":
      return "by-design";
    case "sui": case "ada":
      return "question";
    case "canton":
      return "special";
    default:
      return "lookup";
  }
}

// One provider covers every EVM chain below, so each check adds one third party, not twelve.
export const EVM_CHAINS: { name: string; host: string; id: number }[] = [
  { name: "Ethereum", host: "ethereum-rpc.publicnode.com", id: 1 },
  { name: "BNB Smart Chain", host: "bsc-rpc.publicnode.com", id: 56 },
  { name: "Base", host: "base-rpc.publicnode.com", id: 8453 },
  { name: "Arbitrum One", host: "arbitrum-one-rpc.publicnode.com", id: 42161 },
  { name: "OP Mainnet", host: "optimism-rpc.publicnode.com", id: 10 },
  { name: "Polygon", host: "polygon-bor-rpc.publicnode.com", id: 137 },
  { name: "Avalanche C-Chain", host: "avalanche-c-chain-rpc.publicnode.com", id: 43114 },
  { name: "Cronos", host: "cronos-evm-rpc.publicnode.com", id: 25 },
  { name: "HyperEVM", host: "hyperliquid-rpc.publicnode.com", id: 999 },
  { name: "Linea", host: "linea-rpc.publicnode.com", id: 59144 },
  { name: "Gnosis", host: "gnosis-rpc.publicnode.com", id: 100 },
  { name: "Sonic", host: "sonic-rpc.publicnode.com", id: 146 },
  // Added 8 December 2026: each answered chain ID, nonce and code, with CORS, three times out of three.
  { name: "Scroll", host: "scroll-rpc.publicnode.com", id: 534352 },
  { name: "Mantle", host: "mantle-rpc.publicnode.com", id: 5000 },
  { name: "Celo", host: "celo-rpc.publicnode.com", id: 42220 },
  { name: "opBNB", host: "opbnb-rpc.publicnode.com", id: 204 },
  { name: "Unichain", host: "unichain-rpc.publicnode.com", id: 130 },
  { name: "Taiko", host: "taiko-rpc.publicnode.com", id: 167000 },
  { name: "Berachain", host: "berachain-rpc.publicnode.com", id: 80094 },
  { name: "Soneium", host: "soneium-rpc.publicnode.com", id: 1868 },
];
export const EVM_CHAIN_NAMES = EVM_CHAINS.map((c) => c.name);

/** Hosts the visitor is told about before pressing Check. */
export function providersFor(d: Detected): string[] {
  if (modeFor(d) !== "lookup") return [];
  switch (d.chain) {
    case "btc": return d.kind === "p2pkh" || d.kind === "p2sh" || d.kind === "p2wpkh" ? ["mempool.space", "api.haskoin.com"] : ["mempool.space"];
    case "ltc": return ["litecoinspace.org"];
    case "doge": return ["api.blockcypher.com"];
    case "bch": return ["api.haskoin.com"];
    case "zec": return ["explorer.zec.zelcore.io"];
    case "evm": return ["publicnode.com", "api.hyperliquid.xyz"];
    case "tron": return ["api.trongrid.io"];
    case "xrp": return ["xrplcluster.com"];
    case "ton": return ["toncenter.com"];
    case "hbar": return ["mainnet-public.mirrornode.hedera.com"];
    case "near": return ["rpc.mainnet.fastnear.com"];
    case "avax-xp": return ["data-api.avax.network"];
    case "cro-pos": return ["cronos-pos-rest.publicnode.com"];
    default: return [];
  }
}

/** A field the verdict depends on must be a number; anything else is "could not tell", never "no". */
function num(v: unknown, host: string): number {
  const n = typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new LookupError(`${host} gave an answer we could not read`);
  return n;
}

const BURN = new Set(["0x0000000000000000000000000000000000000000", "0x000000000000000000000000000000000000dead"]);
const seen = (hosts: string[]) => `Looked up just now on ${hosts.join(" and ")}, from your browser.`;

export async function lookup(d: Detected): Promise<Observation> {
  try {
    switch (d.chain) {
      case "btc":
        return await esplora(d, "https://mempool.space/api", "bc");
      case "ltc":
        return await esplora(d, "https://litecoinspace.org/api", "ltc");
      case "doge":
        return await blockcypherDoge(d.address);
      case "bch":
        return await haskoinBch(d);
      case "zec":
        return await zelcoreZec(d.address);
      case "evm":
        return await evm(d.address);
      case "tron":
        return await tron(d.address);
      case "xrp":
        return await xrpl(d.address);
      case "ton":
        return await ton(d.address);
      case "hbar":
        return await hedera(d.address);
      case "near":
        return await near(d);
      case "avax-xp":
        return await avalancheXP(d.address);
      case "cro-pos":
        return await cronosPos(d.address);
      default:
        return { sent: null, notes: [], source: "" };
    }
  } catch (e) {
    const why = e instanceof LookupError ? e.message : "the lookup failed";
    return { sent: null, retry: true, notes: [`The explorer could not answer: ${why}.`], source: "Nothing was stored." };
  }
}

// ---------------------------------------------------------------- Bitcoin, Litecoin (Esplora)

interface EsploraStats { funded_txo_count: number; funded_txo_sum: number; spent_txo_count: number; spent_txo_sum: number; tx_count: number }
interface EsploraAddr { chain_stats: EsploraStats; mempool_stats: EsploraStats }

/** The legacy and native SegWit forms of one key hash: a spend from either reveals the key. */
async function twinOf(d: Detected, hrp: "bc" | "ltc"): Promise<string | null> {
  const legacyVersion = hrp === "bc" ? 0x00 : 0x30;
  if (d.kind === "p2pkh") {
    const body = await base58check(d.address);
    return body ? segwitEncode(hrp, 0, body.slice(1)) : null;
  }
  if (d.kind === "p2wpkh") {
    const w = segwitDecode(d.address, hrp);
    return w ? base58checkEncode(new Uint8Array([legacyVersion, ...w.program])) : null;
  }
  return null;
}

async function esplora(d: Detected, base: string, hrp: "bc" | "ltc"): Promise<Observation> {
  const host = new URL(base).host;
  const twin = d.chain === "btc" || d.chain === "ltc" ? await twinOf(d, hrp) : null;
  const addrs = [d.address, ...(twin ? [twin] : [])];
  // Bitcoin and Bitcoin Cash share every key from before the August 2017 split: a spend on the
  // Bitcoin Cash side reveals the key on Bitcoin too.
  const legacy = d.chain === "btc" ? (d.kind === "p2wpkh" ? twin : d.kind === "p2pkh" || d.kind === "p2sh" ? d.address : null) : null;
  const forkSide = legacy ? haskoin("bch", legacy).then(spentAt, () => null) : Promise.resolve(false);
  const res = (await Promise.all(addrs.map((a) => getJson(`${base}/address/${a}`)))) as Partial<EsploraAddr>[];
  let spent = 0, txs = 0, bal = 0;
  for (const r of res)
    for (const st of [r.chain_stats, r.mempool_stats]) {
      const f = (st ?? {}) as Partial<EsploraStats>;
      spent += num(f.spent_txo_count, host);
      txs += num(f.tx_count, host);
      bal += num(f.funded_txo_sum, host) - num(f.spent_txo_sum, host);
    }
  const notes: string[] = [];
  if (twin) notes.push(`We also checked the ${d.kind === "p2wpkh" ? "legacy (1... or L...)" : "native SegWit"} form of the same key.`);
  if (d.kind === "p2sh" || d.kind === "p2wsh")
    notes.push(
      spent > 0
        ? "This is a script address. If it is a multisig, its first spend revealed every cosigner's key, not just the ones that signed."
        : "This is a script address. If it is a multisig, its first spend will reveal every cosigner's key, not just the ones that sign.",
    );
  const fork = await forkSide;
  const hosts = legacy ? [host, "api.haskoin.com"] : [host];
  if (spent > 0) return { sent: true, holds: bal > 0, unused: false, notes, source: seen(hosts) };
  if (fork === true && d.kind === "p2sh") {
    // A wrapped SegWit (3...) output spends on Bitcoin Cash with its script alone, without the key.
    notes.push("Its Bitcoin Cash side has been spent. For a wrapped SegWit address that does not always reveal the key, so we cannot tell.");
    return { sent: null, holds: bal > 0, notes, source: seen(hosts) };
  }
  if (fork === true) {
    notes.push("Its Bitcoin Cash side has been spent, and that revealed the key on Bitcoin too.");
    return { sent: true, holds: bal > 0, unused: false, notes, source: seen(hosts) };
  }
  if (fork === null) {
    notes.push("Bitcoin Cash coins at the same key could not be checked (api.haskoin.com did not answer), so we cannot tell yet.");
    return { sent: null, retry: true, holds: bal > 0, notes, source: seen(hosts) };
  }
  return { sent: false, holds: bal > 0, unused: txs === 0, notes, source: seen(hosts), alsoOn: legacy ? "bch" : undefined };
}

// ---------------------------------------------------------------- Dogecoin, Bitcoin Cash, Zcash

async function blockcypherDoge(a: string): Promise<Observation> {
  const h = "api.blockcypher.com";
  const r = (await getJson(`https://api.blockcypher.com/v1/doge/main/addrs/${a}/balance`)) as Record<string, unknown>;
  return {
    sent: num(r.total_sent, h) > 0 || num(r.unconfirmed_balance, h) < 0, holds: num(r.final_balance, h) > 0, unused: num(r.n_tx, h) === 0,
    notes: [], source: seen(["api.blockcypher.com"]),
  };
}

interface HaskoinBalance { received: number; confirmed: number; unconfirmed: number; txs: number }

async function haskoin(net: "btc" | "bch", a: string): Promise<HaskoinBalance> {
  const h = "api.haskoin.com";
  const r = (await getJson(`https://api.haskoin.com/${net}/address/${a}/balance`)) as Record<string, unknown>;
  return { received: num(r.received, h), confirmed: num(r.confirmed, h), unconfirmed: num(r.unconfirmed, h), txs: num(r.txs, h) };
}

/** Coins left the address: what it received is more than what it still holds. */
const spentAt = (b: HaskoinBalance) => b.received > b.confirmed + b.unconfirmed;

/** The legacy (1... or 3...) form of a Bitcoin Cash address, which is also its Bitcoin address. */
async function legacyOfBch(a: string): Promise<string | null> {
  if (/^[13]/.test(a)) return a;
  const c = cashaddrDecode(a.includes(":") ? a : `bitcoincash:${a}`);
  if (!c || c.hash.length !== 20 || (c.type !== 0 && c.type !== 1)) return null;
  return base58checkEncode(new Uint8Array([c.type === 0 ? 0x00 : 0x05, ...c.hash]));
}

async function haskoinBch(d: Detected): Promise<Observation> {
  const legacy = await legacyOfBch(d.address);
  // No legacy form (a 32-byte script hash) means no Bitcoin side to check, not a failed check.
  const btcSide = legacy ? haskoin("btc", legacy).then(spentAt, () => null) : Promise.resolve(false);
  const b = await haskoin("bch", d.address);
  const notes = ["Coins that sat at a key before the August 2017 split exist on both Bitcoin and Bitcoin Cash. A spend on either chain revealed the key for both."];
  const source = seen(["api.haskoin.com"]);
  const holds = b.confirmed + b.unconfirmed > 0;
  if (spentAt(b)) return { sent: true, holds, notes, source };
  const other = await btcSide;
  if (other === true) {
    notes.push("It has been spent on the Bitcoin side, which revealed the key here too.");
    return { sent: true, holds, notes, source };
  }
  if (other === null) {
    notes.push("The Bitcoin side of the same key could not be checked, so we cannot tell yet.");
    return { sent: null, retry: true, holds, notes, source };
  }
  return { sent: false, holds, unused: b.txs === 0, notes, source, alsoOn: legacy ? "btc" : undefined };
}

async function zelcoreZec(a: string): Promise<Observation> {
  const h = "explorer.zec.zelcore.io";
  const r = (await getJson(`https://explorer.zec.zelcore.io/api/addr/${a}?noTxList=1`)) as Record<string, unknown>;
  return {
    sent: num(r.totalSentSat, h) > 0 || num(r.unconfirmedBalanceSat, h) < 0, holds: num(r.balanceSat, h) > 0, unused: num(r.txApperances, h) === 0,
    notes: [], source: seen(["explorer.zec.zelcore.io"]),
  };
}

// ---------------------------------------------------------------- EVM chains

interface RpcReply { id: number; result?: string; error?: { message?: string } }

const HEX = /^0x[0-9a-f]+$/i;
const CODE = /^0x[0-9a-f]*$/i;
/** EIP-7702: an account that delegates to code keeps its own key; its code is 0xef0100 + a 20-byte address. */
const isDelegation = (code: string) => code.startsWith("0xef0100") && code.length === 2 + 46;

async function evm(addr: string): Promise<Observation> {
  if (BURN.has(addr))
    return { sent: false, keyless: true, notes: ["This is a burn address: nobody has its key, so there is nothing to protect."], source: "No lookup needed." };
  const calls = (a: string) => [
    { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
    { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [a, "latest"] },
    { jsonrpc: "2.0", id: 3, method: "eth_getCode", params: [a, "latest"] },
  ];
  const hyperCore = hyperliquid(addr);
  const results = await Promise.all(
    EVM_CHAINS.map(async (c) => {
      try {
        const r = (await postJson(`https://${c.host}`, calls(addr))) as RpcReply[];
        // A chain counts only if all three answers are there: a missing nonce is not a zero nonce.
        const get = (id: number, shape = HEX) => {
          const v = Array.isArray(r) ? r.find((x) => x.id === id)?.result : undefined;
          return typeof v === "string" && shape.test(v) ? v : null;
        };
        const [id, nonce, code] = [get(1), get(2), get(3, CODE)];
        if (id === null || nonce === null || code === null || parseInt(id, 16) !== c.id) return { c, ok: false as const };
        return { c, ok: true as const, nonce: parseInt(nonce, 16), code: code.toLowerCase() };
      } catch {
        return { c, ok: false as const };
      }
    }),
  );
  const ok = results.flatMap((r) => (r.ok ? [r] : []));
  const failed = results.filter((r) => !r.ok).map((r) => r.c.name);
  if (!ok.length) throw new LookupError("publicnode.com did not answer for any chain");
  const core = await hyperCore;
  const hosts = ["publicnode.com", "api.hyperliquid.xyz"];
  const notes: string[] = [];
  if (core.role === "keyless") {
    notes.push("On Hyperliquid this is a vault or sub-account. It has no key of its own: the key of the account that runs it controls the funds.");
    return { sent: false, keyless: true, controlled: true, next: core.master ? [core.master] : undefined, notes, source: seen(hosts) };
  }

  // Code decides whether this is a contract, not the nonce: contracts start at nonce 1 (EIP-161).
  const contract = ok.find((r) => r.code !== "0x" && !isDelegation(r.code));
  if (contract) {
    const owners = await safeOwners(contract.c.host, addr).catch(() => []);
    notes.push(
      owners.length
        ? `This is a smart contract wallet on ${contract.c.name}. It has no key of its own: its owners' keys control it. Check each owner address below.`
        : `This is a smart contract on ${contract.c.name}. It has no key of its own. Check the addresses that sign for it.`,
    );
    return { sent: null, contract: { owners }, notes, source: seen(hosts) };
  }
  const delegated = ok.some((r) => isDelegation(r.code));
  const sentOn = ok.filter((r) => r.nonce > 0).map((r) => r.c.name);
  if (delegated) notes.push("This account delegates to a smart account (EIP-7702). Setting that up meant signing with its key, so the key is public.");
  if (core.role === "signed") notes.push("It has signed actions on Hyperliquid's exchange (trades, transfers or withdrawals), and every one carries its signature.");
  if (sentOn.length) notes.push(`Sent at least one transaction on ${sentOn.join(", ")}.`);
  if (sentOn.length || delegated || core.role === "signed") return { sent: true, notes, source: seen(hosts) };

  const unchecked = [...failed, ...(core.role === "unknown" ? ["Hyperliquid's exchange"] : [])];
  const gap = `Nothing sent on the ${ok.length} chain${ok.length === 1 ? "" : "s"} that answered, but ${listOf(unchecked)} did not answer, so we cannot tell yet.`;
  if (core.role === "agent") {
    // An API wallet signs every order with its own key, but nothing public counts its orders.
    notes.push("On Hyperliquid this is an API wallet. It signs every order it places with its own key, so if it has traded, its key is public. It holds no funds: check the main account's address too.");
    if (unchecked.length) notes.push(gap);
    return {
      sent: null, apiWallet: true, retry: unchecked.length ? true : undefined, next: core.master ? [core.master] : undefined, notes, source: seen(hosts),
      question: "Without asking any explorer: has this API wallet ever placed an order or signed any other action on Hyperliquid?",
    };
  }
  if (unchecked.length) {
    notes.push(gap);
    return { sent: null, retry: true, notes, source: seen(hosts) };
  }
  notes.push(
    `No transaction from it on the ${ok.length} EVM chains we checked (listed under What we check), and no actions on Hyperliquid's exchange. A transaction on any other EVM chain (X Layer, ZKsync, Blast, Injective and others) reveals the same key, and so does one from a NEAR account at this same 0x address: if it has sent on any of them, treat the key as exposed.`,
    // A near.com passkey account's ID is 0x + 20 bytes of keccak256("p256" || key): no Ethereum key behind it.
    "A near.com account created with a passkey has a 0x address too, but no Ethereum key, so this result says nothing about it. Its passkey's public key (P-256, a curve the 3 December warning did not name) is published on NEAR once it signs for your Main account.",
  );
  return { sent: false, notes, source: seen(hosts) };
}

const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * Hyperliquid's exchange (HyperCore) uses the same 0x key. Every action on it is signed and
 * kept in the public block data. Its role and nRequestsUsed are the only signals: received
 * tokens make an address a "user" and give it trading volume without any signature of its own.
 */
interface HyperCore { role: "signed" | "none" | "agent" | "keyless" | "unknown"; master?: string }

async function hyperliquid(addr: string): Promise<HyperCore> {
  const info = "https://api.hyperliquid.xyz/info";
  try {
    const r = (await postJson(info, { type: "userRole", user: addr })) as { role?: string; data?: { user?: unknown; master?: unknown } };
    const m = r.data?.master ?? r.data?.user;
    // Lowercase, like Safe owners: an address the page produced must never fail its own checksum check.
    const master = typeof m === "string" && /^0x[0-9a-fA-F]{40}$/.test(m) ? m.toLowerCase() : undefined;
    if (r.role === "agent") return { role: "agent", master };
    if (r.role === "vault" || r.role === "subAccount") return { role: "keyless", master };
    if (r.role === "missing") return { role: "none" };
    if (r.role !== "user") return { role: "unknown" };
    const used = ((await postJson(info, { type: "userRateLimit", user: addr })) as { nRequestsUsed?: number }).nRequestsUsed;
    return { role: typeof used !== "number" ? "unknown" : used > 0 ? "signed" : "none" };
  } catch {
    return { role: "unknown" };
  }
}

/** Safe's getOwners(): selector 0xa0e67e2b, returns address[]. */
async function safeOwners(host: string, addr: string): Promise<string[]> {
  const r = (await postJson(`https://${host}`, {
    jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: addr, data: "0xa0e67e2b" }, "latest"],
  })) as RpcReply;
  const hex = (r.result ?? "").slice(2);
  if (hex.length < 128) return [];
  const n = parseInt(hex.slice(64, 128), 16);
  if (!(n > 0 && n <= 50) || hex.length < 128 + n * 64) return [];
  return Array.from({ length: n }, (_, i) => "0x" + hex.slice(128 + i * 64 + 24, 128 + (i + 1) * 64));
}

// ---------------------------------------------------------------- TRON

async function tron(a: string): Promise<Observation> {
  const r = (await getJson(`https://api.trongrid.io/v1/accounts/${a}/transactions?only_from=true&limit=1`)) as
    { success?: boolean; data?: unknown[] };
  if (!r.success || !Array.isArray(r.data)) throw new LookupError("api.trongrid.io gave no answer");
  return {
    sent: r.data.length > 0,
    // A signature for another account, and the same key's 0x form, are on the card (verdict.ts leaks() and scope()).
    notes: [],
    source: seen(["api.trongrid.io"]),
  };
}

// ---------------------------------------------------------------- XRP Ledger

interface XrplTx {
  tx_json?: { Account?: string; SigningPubKey?: string; Delegate?: string; Signers?: { Signer?: { Account?: string; SigningPubKey?: string } }[] };
  meta?: { AffectedNodes?: Record<string, { LedgerEntryType?: string; NewFields?: { Account?: string; Sequence?: number } }>[] };
}
interface XrplSignerList { SignerQuorum?: number; SignerEntries?: { SignerEntry?: { Account?: string; SignerWeight?: number } }[] }

const XRPL_SIGNERS = "A key that signs only as one of another account's multi-signature signers leaves no history of its own, so it would not show here.";
const XRPL_MORE = "It has more history than this page reads, and a signature by its key (for another account, as its regular key or delegate) could be further back.";
// Addresses nobody holds a key for: ACCOUNT_ZERO, ACCOUNT_ONE and the other well-known black holes.
const XRPL_BLACKHOLES = new Set(["rrrrrrrrrrrrrrrrrrrrrhoLvTp", "rrrrrrrrrrrrrrrrrrrrBZbvji", "rrrrrrrrrrrrrrrrrNAMEtxvNvQ", "rrrrrrrrrrrrrrrrrrrn5RM1rHd"]);

// An XRPL account ID is RIPEMD-160 of SHA-256 of its master public key, so a signature in an
// address's history (its own, or another account's that it signed as regular key or delegate)
// belongs to a key whose hash says whose master or regular key it is.
const xrplId = async (address: string) => {
  const body = await base58check(address, XRP_ALPHABET);
  return body?.length === 21 ? hex(body.slice(1)) : "";
};
const keyId = async (pk: string) =>
  /^([0-9a-f]{2}){33}$/i.test(pk) ? hex(ripemd160(await sha256(Uint8Array.from(pk.match(/../g)!, (h) => parseInt(h, 16))))) : "";

async function xrpl(a: string): Promise<Observation> {
  const url = "https://xrplcluster.com/";
  const source = seen(["xrplcluster.com"]);
  if (XRPL_BLACKHOLES.has(a))
    return { sent: false, keyless: true, notes: ["This is a well-known black-hole address: its account ID was chosen, not derived from a key, so nobody holds a key for it."], source };
  const info = (await postJson(url, { method: "account_info", params: [{ account: a, ledger_index: "validated", api_version: 2, signer_lists: true }] })) as
    { result: { error?: string; account_data?: { Sequence: number; Flags?: number; OwnerCount?: number; AMMID?: string; VaultID?: string; RegularKey?: string }; signer_lists?: XrplSignerList[] } };
  const res = info.result;
  if (res.error === "actMalformed") throw new LookupError("xrplcluster.com says the address is malformed");
  if (res.error && res.error !== "actNotFound") throw new LookupError(`xrplcluster.com answered ${res.error.slice(0, 30)}`);
  const ad = res.account_data;
  if (ad?.AMMID || ad?.VaultID)
    return { sent: false, keyless: true, notes: ["This is an AMM or vault account. It has no key, so there is nothing to protect."], source };
  const disabled = ((ad?.Flags ?? 0) & 0x00100000) !== 0;
  const list = res.signer_lists?.[0];
  const signers = (list?.SignerEntries ?? []).map((e) => ({ account: e.SignerEntry?.Account ?? "", weight: e.SignerEntry?.SignerWeight ?? 0 }));

  // Delegates: accounts it lets sign some transactions for it (XLS-75). The list also holds grants made
  // to this account, as someone's delegate. Two pages of 400 directory entries at most.
  let scanned: { granted: string[]; settled: boolean } | undefined;
  const delegates = async () => {
    if (scanned) return scanned;
    let marker: unknown, pages = 0;
    const granted: string[] = [];
    do {
      const r = (await postJson(url, { method: "account_objects", params: [{ account: a, type: "delegate", ledger_index: "validated", limit: 400, api_version: 2, ...(marker === undefined ? {} : { marker }) }] })) as
        { result: { account_objects?: { Account?: string; Authorize?: string }[]; marker?: unknown } };
      // An error reply carries no list.
      if (!Array.isArray(r.result.account_objects)) throw new LookupError("xrplcluster.com could not list the account's delegates");
      for (const o of r.result.account_objects) if (o?.Account === a || o?.Account === undefined) granted.push(o?.Authorize ?? "");
      marker = r.result.marker;
    } while (marker !== undefined && ++pages < 2);
    return (scanned = { granted, settled: marker === undefined });
  };
  // A regular key nobody holds: with the master key disabled and no signer list, only a delegate could sign.
  const hole = !!ad?.RegularKey && XRPL_BLACKHOLES.has(ad.RegularKey);
  if (disabled && !list && hole) {
    const del = ad?.OwnerCount === 0 ? { granted: [], settled: true } : await delegates();
    if (del.settled && !del.granted.length)
      return { sent: false, keyless: true, notes: ["It is blackholed: its master key is disabled, its regular key is an address nobody holds a key for, and it has no signer list or delegate, so no key can move what it holds."], source };
  }

  // The history, oldest first: 20 entries; when those show no signature and its sequence has not
  // moved on, 100 more; and the latest 20 when a key that signs for it now has not signed yet.
  const page = async (limit: number, marker?: unknown, forward = true) => {
    const r = (await postJson(url, {
      method: "account_tx",
      params: [{ account: a, ledger_index_min: -1, ledger_index_max: -1, forward, limit, api_version: 2, ...(marker === undefined ? {} : { marker }) }],
    })) as { result: { error?: string; ledger_index_min?: number; transactions?: XrplTx[]; marker?: unknown } };
    if (r.result.error || !Array.isArray(r.result.transactions)) throw new LookupError("xrplcluster.com could not list the account's history");
    return r.result;
  };
  const id = await xrplId(a);
  const read = async (txs: XrplTx[]) => {
    // A Batch's inner transactions carry no signature (an empty key), so they add none here.
    const sigs: { pk: string; as?: string }[] = [];
    for (const t of txs) {
      const j = t.tx_json;
      if (!j) continue;
      if (j.SigningPubKey) sigs.push({ pk: j.SigningPubKey, as: j.Delegate ?? j.Account });
      for (const m of j.Signers ?? []) if (m.Signer?.SigningPubKey) sigs.push({ pk: m.Signer.SigningPubKey, as: m.Signer.Account });
    }
    const ids = await Promise.all(sigs.map((g) => keyId(g.pk)));
    const regularId = ad?.RegularKey ? await xrplId(ad.RegularKey) : "";
    return {
      master: id ? sigs.find((_, i) => ids[i] === id)?.pk : undefined,
      regular: regularId ? sigs.find((_, i) => ids[i] === regularId)?.pk : undefined,
      // The keys an account (a signer or delegate) signed with, anywhere: each can sign for it.
      signedBy: (acct: string) => sigs.filter((g) => g.as === acct).map((g) => g.pk),
      // Used: its key signed anywhere, it signed for itself or as another account's delegate, or a
      // transaction of its own (multi-signed, a delegate's, a Batch's inner one) is in the history.
      used: (id !== "" && ids.includes(id)) || sigs.some((g) => g.as === a) || txs.some((t) => t.tx_json?.Account === a),
    };
  };

  const first = await page(20);
  let txs = first.transactions!;
  let more = first.marker !== undefined;
  let r = await read(txs);
  let S0: number | undefined;
  for (const t of txs)
    for (const n of t.meta?.AffectedNodes ?? []) {
      const c = n.CreatedNode;
      if (S0 === undefined && c?.LedgerEntryType === "AccountRoot" && c.NewFields?.Account === a) S0 = c.NewFields.Sequence;
    }
  const S = ad?.Sequence;
  const movedOn = S !== undefined && S0 !== undefined && S > S0;
  if (!r.used && !movedOn && more) {
    const next = await page(100, first.marker);
    txs = [...txs, ...next.transactions!];
    more = next.marker !== undefined;
    r = await read(txs);
  }
  const unseen = () => (ad?.RegularKey && !hole && !r.regular) || (!disabled && !r.master) || signers.some((g) => !r.signedBy(g.account).length);
  const decided = () => !disabled && !!r.master && !r.master.toUpperCase().startsWith("ED");
  if (more && (r.used || movedOn) && unseen() && !decided()) r = await read([...txs, ...(await page(20, undefined, false)).transactions!]);
  const fullHistory = (first.ledger_index_min ?? Infinity) <= 32570;

  if (res.error === "actNotFound") {
    if (!r.used && !fullHistory) throw new LookupError("xrplcluster.com could not show full history");
    if (!r.used && more) return { sent: null, notes: [XRPL_MORE], source };
    // A key that only signs as one of another account's multi-signature signers leaves no history here.
    if (!r.used) return { sent: false, unused: true, notes: [XRPL_SIGNERS], source };
  } else {
    if (S === undefined) throw new LookupError("xrplcluster.com gave no account data");
    if (S0 === undefined && !fullHistory) throw new LookupError("xrplcluster.com could not show full history");
    if (!r.used && !(S > (S0 ?? 1))) return more ? { sent: null, notes: [XRPL_MORE], source } : { sent: false, notes: [XRPL_SIGNERS], source };
  }

  // The keys that can sign for it now: its master key (unless disabled), its regular key, its signer
  // list and its delegates. Red when the master key or regular key read is secp256k1, when the master
  // key never signed in what was read (secp256k1 is XRPL's default), or when its signers were seen
  // signing with secp256k1 keys that together meet its quorum (or a delegate with one). Ed25519 only
  // for an account whose master and regular keys were read on Ed25519 and that has no signer list and
  // no delegate: a signer's or delegate's other keys are not read here. Otherwise the curve is unknown.
  const ed = (pk: string) => pk.toUpperCase().startsWith("ED");
  const notes: string[] = disabled ? ["Its master key is disabled."] : [];
  const open: string[] = [];
  const red = (key: Observation["xrplKey"], note?: string): Observation => ({ sent: true, notes: note ? [...notes, note] : notes, source, xrplKey: key });
  const regularSecp = !!r.regular && !ed(r.regular);
  if (!disabled && (!r.master || !ed(r.master))) return red("master", regularSecp ? "Its regular key, which signs for it too, is secp256k1." : undefined);
  if (regularSecp) return red("regular", "Its regular key, which signs for it, is secp256k1.");
  if (hole) notes.push("Its regular key is an address nobody holds a key for.");
  else if (ad?.RegularKey && !r.regular) open.push("Its regular key has not signed in the history this page read, so its curve is not known here.");
  if (list) {
    const secpWeight = signers.filter((g) => r.signedBy(g.account).some((pk) => !ed(pk))).reduce((sum, g) => sum + g.weight, 0);
    if (secpWeight >= (list.SignerQuorum ?? 1)) return red("signers", "Its signers have signed with secp256k1 keys, enough together to meet its quorum.");
    if (secpWeight > 0) open.push("Some of its signers have signed with secp256k1 keys, though not enough together to meet its quorum.");
    open.push("A signer list can sign for it, and this page does not read every key its signers hold.");
  }
  // A delegate is charged to its owner's object count: an account that owns nothing has none.
  const delegated = txs.some((t) => t.tx_json?.Account === a && !!t.tx_json?.Delegate);
  if (ad && ad.OwnerCount !== 0 && (!open.length || delegated)) {
    const del = await delegates();
    if (del.granted.some((d) => r.signedBy(d).some((pk) => !ed(pk))))
      return red("delegate", "An account it lets sign for it (a delegate) has signed with a secp256k1 key.");
    if (del.granted.length) open.push("It lets other accounts (delegates) sign some transactions for it, and this page does not read every key they hold.");
    else if (!del.settled) open.push("It owns more ledger objects than this page reads, so the page could not rule out a delegate that signs for it.");
  }
  if (open.length) return { sent: true, notes: [...notes, ...open], source, curve: "unknown" };
  return { sent: true, notes: [...notes, "The keys that sign for this account are Ed25519, not secp256k1."], source, curve: "Ed25519" };
}

// ---------------------------------------------------------------- TON, Hedera

async function ton(a: string): Promise<Observation> {
  const r = (await getJson(`https://toncenter.com/api/v2/getWalletInformation?address=${encodeURIComponent(a)}`)) as
    { ok: boolean; result?: { account_state?: string } };
  if (!r.ok || !r.result?.account_state) throw new LookupError("toncenter.com gave no answer");
  const state = r.result.account_state;
  if (state === "active" || state === "frozen")
    return { sent: true, notes: ["The wallet contract has been deployed, which published its public key on-chain."], source: seen(["toncenter.com"]) };
  if (state !== "uninitialized") throw new LookupError(`toncenter.com reported an account state we do not know (${state.slice(0, 20)})`);
  return { sent: false, notes: ["The wallet contract has not been deployed yet, so only a hash of its key is public. Its first outgoing transfer deploys it."], source: seen(["toncenter.com"]) };
}

async function hedera(a: string): Promise<Observation> {
  const r = (await getJson(`https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/${a}?transactions=false`)) as
    { key?: { _type?: string } | null; evm_address?: string };
  if (!("key" in r)) throw new LookupError("mainnet-public.mirrornode.hedera.com gave no key field");
  const t = r.key?._type;
  if (!r.key)
    return /^0x0{24}/.test(r.evm_address ?? "")
      ? { sent: false, keyless: true, notes: ["This is a system account with no key, so there is nothing to protect."], source: seen(["mainnet-public.mirrornode.hedera.com"]) }
      : { sent: false, notes: ["This account has no key yet (a hollow account). Its first transaction will publish it."], source: seen(["mainnet-public.mirrornode.hedera.com"]) };
  const tree = t === "ProtobufEncoded" ? hederaKeyTree((r.key as { key?: unknown }).key) : null;
  // A key that is a contract ID: the contract's code controls the account, and it has no key of its own.
  if (tree && "leaf" in tree && tree.leaf === "contract")
    return { sent: null, contract: { owners: [] }, notes: ["Its key is a contract: that contract's code controls it."], source: seen(["mainnet-public.mirrornode.hedera.com"]) };
  const curve = t === "ECDSA_SECP256K1" || (tree && satisfiedBy(tree, "secp")) ? "secp256k1"
    : t === "ED25519" || (tree && onlyEd(tree)) ? "Ed25519"
    : undefined;
  const kind = t === "ECDSA_SECP256K1" ? "a secp256k1 key, the curve the 3 December warning named"
    : t === "ED25519" ? "an Ed25519 key"
    : curve === "secp256k1" ? "a key list that secp256k1 keys alone can satisfy, on the curve the 3 December warning named"
    : curve === "Ed25519" ? "a key list of Ed25519 keys only"
    : "a key list, and this page cannot tell which curves it relies on";
  return { sent: true, notes: [`Hedera stores every account's key in public state. This one uses ${kind}.`], source: seen(["mainnet-public.mirrornode.hedera.com"]), curve };
}

// A Hedera Key (protobuf, hedera-protobufs basic_types.proto): ed25519 = 2, ECDSA_secp256k1 = 7,
// thresholdKey = 5 {threshold = 1, keys = 2}, keyList = 6 {keys = 1, repeated}, contractID = 1 and
// delegatable_contract_id = 8 (the contract authorizes itself); RSA and ECDSA P-384 are other leaves.
// Nesting is at most 15 levels. Like the node (DefaultKeyVerifier), every listed key that signs counts
// toward a threshold, a key listed twice twice, and the threshold is clamped to [1, number of keys].
type HKey = { leaf: "ed" | "secp" | "contract" | "other" } | { need: number; keys: HKey[] };

export function hederaKeyTree(hex: unknown): HKey | null {
  // A Hedera transaction is at most 6 KB, so a real key is shorter than that.
  if (typeof hex !== "string" || hex.length > 12288 || !/^([0-9a-f]{2})+$/i.test(hex)) return null;
  const b = hex.match(/../g)!.map((h) => parseInt(h, 16));
  const varint = (pos: { p: number }, end: number) => {
    let v = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      if (pos.p >= end) throw new Error("short");
      const x = b[pos.p++];
      v += (x & 0x7f) * 2 ** shift;
      if (!(x & 0x80)) return v;
    }
    throw new Error("long");
  };
  // Each field: [number, wire type, start, end] (length-delimited) or a varint value in start.
  const fields = (start: number, end: number) => {
    const out: [number, number, number, number][] = [];
    const pos = { p: start };
    while (pos.p < end) {
      const tag = varint(pos, end), n = Math.floor(tag / 8), w = tag % 8;
      if (w === 0) out.push([n, 0, varint(pos, end), 0]);
      else if (w === 2) {
        const len = varint(pos, end);
        if (pos.p + len > end) throw new Error("overrun");
        out.push([n, 2, pos.p, pos.p + len]);
        pos.p += len;
      } else throw new Error("wire");
    }
    return out;
  };
  const list = (start: number, end: number, depth: number) => fields(start, end).filter((f) => f[0] === 1 && f[1] === 2).map((f) => key(f[2], f[3], depth + 1));
  const key = (start: number, end: number, depth: number): HKey => {
    if (depth > 15) throw new Error("deep");
    const fs = fields(start, end);
    if (fs.length !== 1 || fs[0][1] !== 2) throw new Error("oneof");
    const [n, , s, e] = fs[0];
    if (n === 2) return { leaf: "ed" };
    if (n === 7) return { leaf: "secp" };
    if (n === 1 || n === 8) return { leaf: "contract" };
    if (n === 6) {
      const keys = list(s, e, depth);
      return { need: keys.length, keys };
    }
    if (n === 5) {
      const parts = fields(s, e);
      const need = parts.find((f) => f[0] === 1 && f[1] === 0)?.[2] ?? 0;
      const ks = parts.find((f) => f[0] === 2 && f[1] === 2);
      return { need, keys: ks ? list(ks[2], ks[3], depth) : [] };
    }
    return { leaf: "other" };
  };
  try {
    return key(0, b.length, 0);
  } catch {
    return null;
  }
}

/** Can keys of this kind alone sign for the account? */
const satisfiedBy = (k: HKey, kind: "secp"): boolean =>
  "leaf" in k
    ? k.leaf === kind
    : k.keys.length > 0 && k.keys.filter((c) => satisfiedBy(c, kind)).length >= Math.max(1, Math.min(k.need, k.keys.length));
const onlyEd = (k: HKey): boolean => ("leaf" in k ? k.leaf === "ed" : k.keys.length > 0 && k.keys.every(onlyEd));

// ---------------------------------------------------------------- NEAR

// A NEAR account is controlled by its full-access keys (Ed25519, secp256k1 or, since July 2026, the
// post-quantum ML-DSA-65, NEP-645), or by its contract when it has none. Function-call keys can only
// call one contract with no deposit: they cannot move funds or change keys.
const NEAR_RPC = "https://rpc.mainnet.fastnear.com";
const NEAR_HOST = new URL(NEAR_RPC).host;
// The largest possible Ed25519 key (32 bytes of 0xff). Keys list Ed25519 first, then secp256k1, then
// ML-DSA-65, so the page after this key holds every key of the other kinds.
const AFTER_ED25519 = "ed25519:JEKNVnkbo3jma5nREBBJCDoXFVeKkD56V3xKrvRmWxFG";
const NO_CODE = "11111111111111111111111111111111";
const N_SECP = "This account has a full-access key (a key that can move its funds) on secp256k1, the curve the 3 December warning named.";
const N_ED = "This account has an Ed25519 full-access key (a key that can move its funds).";
const N_ALSO_PQ = "It also has a post-quantum ML-DSA-65 full-access key, but an Ed25519 key can still move its funds on its own.";
const N_PQ = "This account's only full-access keys (the keys that can move its funds) are ML-DSA-65, a post-quantum scheme.";
const N_CALLS = (c: string) => `It also has function-call keys on ${c}. A function-call key can only call the one contract named in it, with no deposit attached. It cannot send NEAR or change the account's keys unless that contract is this account's own and allows it, but it can act on what the account holds inside that contract where the contract allows.`;
const N_UNKNOWN = "It has a key of a kind this page does not know yet, so we cannot tell which curve controls it.";
const N_MANY = "It has more access keys than this page reads, so we cannot tell which curve controls it.";
const N_CONTRACT = "Its contract code can move its funds, in the ways that code allows. A wallet built this way checks signatures inside its contract, on whatever scheme it chooses, so this page cannot tell which.";
const N_CODE_TOO = "It also runs contract code, which can move its funds in the ways that code allows, whichever keys it holds.";
const N_LOCKED = "It has no full-access key and no contract, so no key can send its NEAR.";
const N_UNINIT = "This 0u account has received funds but has not been set up yet. Its address holds only a hash of its keys, and they become public when it is set up.";
const N_MISSING_NAMED = "Check the name against your wallet. A NEAR name exists only once it has been created, and this page looked on NEAR mainnet. If you were checking a near.com account, paste the address of the wallet you signed in with.";
const N_IMPLICIT = "This is an implicit account: its ID is the Ed25519 public key it was created with, written in hex, so that key has been public since the account was created (Ed25519, a curve the 3 December warning did not name).";
const N_IMPLICIT_GONE = "That key no longer controls the account: it has been removed from the account's keys. If the account were deleted, a payment to this ID could create it again with that key, so keep the account open.";
const N_MISSING_IMPLICIT = "No account has this ID on NEAR mainnet now. A payment to it would create one controlled by the Ed25519 key the ID spells out, so that key is already public (Ed25519, a curve the 3 December warning did not name). If it is the ID NEAR Intents (near.com) uses for a Solana, TON or Stellar wallet, paste that wallet's own address instead.";
const N_MISSING_0S = "A 0s address belongs to a contract account, and none has been deployed at this one yet. Such an account starts with no key: its contract controls it.";

const nearCurve = (pk: unknown) =>
  typeof pk !== "string" ? null
  : pk.startsWith("ed25519:") ? "Ed25519"
  : pk.startsWith("secp256k1:") ? "secp256k1"
  : pk.startsWith("ml-dsa-65-hash:") || pk.startsWith("ml-dsa-65:") ? "ML-DSA-65"
  : null;
const nearPower = (p: unknown) => {
  if (p === "FullAccess") return "full";
  if (!p || typeof p !== "object" || Object.keys(p).length !== 1) return null;
  const k = Object.keys(p)[0];
  return k === "GasKeyFullAccess" ? "full" : k === "FunctionCall" || k === "GasKeyFunctionCall" ? "call" : null;
};

/** One query: its result, or the error's cause name (an answer, such as UNKNOWN_ACCOUNT). */
async function nearQuery(params: Record<string, unknown>): Promise<{ result?: Record<string, unknown>; cause?: string }> {
  const r = (await postJson(NEAR_RPC, { jsonrpc: "2.0", id: 1, method: "query", params: { finality: "final", ...params } })) as
    { result?: unknown; error?: { cause?: { name?: unknown } } };
  if (r.error) {
    if (typeof r.error.cause?.name === "string") return { cause: r.error.cause.name };
    throw new LookupError(`${NEAR_HOST} gave an error`);
  }
  if (!r.result || typeof r.result !== "object" || "error" in r.result) throw new LookupError(`${NEAR_HOST} gave no answer`);
  return { result: r.result as Record<string, unknown> };
}

async function near(d: Detected): Promise<Observation> {
  const source = seen([NEAR_HOST]);
  const list = (after?: string) => nearQuery({ request_type: "view_access_key_list", account_id: d.address, limit: 100, ...(after ? { after_key: after } : {}) });
  const [acct, first] = await Promise.all([nearQuery({ request_type: "view_account", account_id: d.address }), list()]);
  // Read the account first: some nodes list no keys for an account that does not exist.
  if (acct.cause === "UNKNOWN_ACCOUNT")
    return d.kind === "universal"
      ? { sent: false, unused: true, notes: [], source }
      : { sent: null, missing: true, notes: [d.kind === "deterministic" ? N_MISSING_0S : d.kind === "implicit" ? N_MISSING_IMPLICIT : N_MISSING_NAMED], source };
  const a = acct.result;
  if (!a || typeof a.code_hash !== "string") throw new LookupError(`${NEAR_HOST} gave no account`);
  if (a.state === "uninitialized") return { sent: false, notes: [N_UNINIT], source };
  if (a.state !== undefined) throw new LookupError(`${NEAR_HOST} reported an account state we do not know`);
  const keys: { public_key?: unknown; access_key?: { permission?: unknown } }[] = [];
  const read = (page: { result?: Record<string, unknown>; cause?: string }) => {
    const ks = page.result?.keys;
    if (page.cause || !Array.isArray(ks)) throw new LookupError(`${NEAR_HOST} gave no key list`);
    keys.push(...ks);
    return typeof page.result?.last_key === "string" ? page.result.last_key : null;
  };
  const last = read(first);
  // An implicit account's ID is the Ed25519 key it was created with. Whether that key still holds
  // access is known only when every key was read (one page).
  const hasOriginal = keys.some((k) => typeof k.public_key === "string" && k.public_key.startsWith("ed25519:") && hex(base58Decode(k.public_key.slice(8)) ?? new Uint8Array()) === d.address);
  const pre = d.kind !== "implicit" ? [] : hasOriginal || last ? [N_IMPLICIT] : [N_IMPLICIT, N_IMPLICIT_GONE];
  const out = (o: Observation): Observation => (pre.length ? { ...o, notes: [...pre, ...o.notes] } : o);
  // Over 100 keys: read the rest past every Ed25519 key, which is all a verdict still needs.
  const edTail = !!last?.startsWith("ed25519:");
  const moreTail = last ? read(await list(edTail ? AFTER_ED25519 : last)) !== null : false;
  const full = new Set<string>(), calls = new Set<string>();
  let unknown = false;
  for (const k of keys) {
    const curve = nearCurve(k.public_key), power = nearPower(k.access_key?.permission);
    if (!curve || !power) unknown = true;
    else (power === "full" ? full : calls).add(curve);
  }
  const ecCalls = ["secp256k1", "Ed25519"].filter((c) => calls.has(c));
  const callNote = ecCalls.length ? [N_CALLS(ecCalls.join(" and "))] : [];
  const code = a.code_hash !== NO_CODE || "global_contract_hash" in a || "global_contract_account_id" in a || d.kind === "deterministic";
  const codeNote = code ? [N_CODE_TOO] : [];
  if (full.has("secp256k1")) return out({ sent: true, curve: "secp256k1", notes: [N_SECP, ...codeNote], source });
  if (unknown) return out({ sent: null, notes: [N_UNKNOWN], source });
  if (moreTail) return out({ sent: null, notes: [N_MANY], source });
  if (full.has("Ed25519")) return out({ sent: true, curve: "Ed25519", notes: [N_ED, ...(full.has("ML-DSA-65") ? [N_ALSO_PQ] : []), ...callNote, ...codeNote], source });
  if (edTail) return out({ sent: null, notes: [N_MANY], source });
  // A contract can act for the account on whatever signatures it checks, post-quantum keys or not.
  if (code) return out({ sent: null, contract: { owners: [] }, notes: [...(full.has("ML-DSA-65") ? [N_PQ] : []), N_CONTRACT, ...callNote], source });
  if (full.has("ML-DSA-65")) return out({ sent: true, curve: "ML-DSA-65", notes: [N_PQ, ...callNote], source });
  return out({ sent: false, keyless: true, notes: [N_LOCKED, ...callNote], source });
}

// ---------------------------------------------------------------- Avalanche X/P, Cronos POS

const AVAX_PAGES = 10;

interface AvaxUtxo { addresses?: string[]; consumingTxHash?: string; threshold?: number }

async function avalancheXP(a: string): Promise<Observation> {
  const bare = a.replace(/^[XP]-/, "");
  let multisigOnly = false;
  let partial = false;
  for (const chain of ["x-chain", "p-chain"]) {
    let token: string | undefined;
    for (let page = 0; page < AVAX_PAGES; page++) {
      const url = `https://data-api.avax.network/v1/networks/mainnet/blockchains/${chain}/utxos?addresses=${bare}&includeSpent=true&pageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`;
      const r = (await getJson(url)) as { utxos?: AvaxUtxo[]; nextPageToken?: string };
      if (!Array.isArray(r.utxos)) throw new LookupError("data-api.avax.network gave no outputs list");
      for (const u of r.utxos) {
        if (!u.consumingTxHash) continue;
        const single = (u.threshold ?? 1) === 1 && (u.addresses ?? []).length === 1;
        if (single) return { sent: true, notes: [], source: seen(["data-api.avax.network"]) };
        multisigOnly = true;
      }
      token = r.nextPageToken;
      if (!token) break;
      if (page === AVAX_PAGES - 1) partial = true;
    }
  }
  if (multisigOnly) return { sent: null, notes: ["Only multisig outputs were spent, and a multisig spend need not use every key."], source: seen(["data-api.avax.network"]) };
  if (partial)
    return { sent: null, notes: [`The address has more than ${AVAX_PAGES * 100} outputs on a chain and none we read was spent, so we cannot tell.`], source: seen(["data-api.avax.network"]) };
  return { sent: false, notes: [], source: seen(["data-api.avax.network"]) };
}

async function cronosPos(a: string): Promise<Observation> {
  try {
    const r = (await getJson(`https://cronos-pos-rest.publicnode.com/cosmos/auth/v1beta1/accounts/${a}`)) as
      { account?: { pub_key?: unknown; base_vesting_account?: { base_account?: { pub_key?: unknown } } } };
    if (!r.account) throw new LookupError("cronos-pos-rest.publicnode.com gave no account");
    const pk = r.account.pub_key ?? r.account.base_vesting_account?.base_account?.pub_key ?? null;
    return { sent: pk !== null, notes: [], source: seen(["cronos-pos-rest.publicnode.com"]) };
  } catch (e) {
    if (e instanceof LookupError && / 404$/.test(e.message))
      return { sent: false, unused: true, notes: [], source: seen(["cronos-pos-rest.publicnode.com"]) };
    throw e;
  }
}
