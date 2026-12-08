// Works out what a pasted string is, without the network. Two jobs, in this order:
// 1. Refuse secrets. A recovery phrase, a private key or an extended key never goes
//    anywhere, and the visitor is told why.
// 2. Name the chain and the address type, with the checksum verified where the format
//    has one, so a typo never turns into a lookup of a stranger's address.
import {
  BTC_ALPHABET, XRP_ALPHABET, base58Decode, base58check, bech32Decode, segwitDecode,
  cashaddrDecode, cashaddrEncode, eip55, crc16xmodem, base32Decode, base64Decode, onEd25519Curve,
} from "./encoding.ts";

export type ChainId =
  | "btc" | "ltc" | "doge" | "bch" | "zec" | "evm" | "tron" | "xrp" | "sol" | "xlm"
  | "near" | "sui" | "ton" | "ada" | "hbar" | "tao" | "xmr" | "canton" | "avax-xp" | "cro-pos";

const NO_CHECKSUM = "This address type has no checksum, so it cannot catch a typo. Check it against your wallet.";

export interface Detected {
  chain: ChainId;
  /** Address type id, used by the verdict: p2pkh, p2wpkh, p2tr, account, ... */
  kind: string;
  /** Shown to the visitor: "Bitcoin, native SegWit (bc1q)". */
  label: string;
  /** The address as the lookup sends it. */
  address: string;
  /** Present when the same string is also valid on another chain. */
  alsoValidOn?: ChainId[];
  /** Shown under the detection line, for formats that need a word of caution. */
  note?: string;
}

export type Secret = "seed" | "private-key" | "extended-key" | "hex64";

/**
 * A bare 64-hex string that could be a NEAR implicit account ID: lower case, as NEAR account IDs
 * are, and a point on the Ed25519 curve, as the key it spells out must be to sign. About half of
 * all private keys pass this too, so it only decides whether the page may offer the visitor a
 * NEAR lookup after its private-key warning; it never sends anything by itself.
 */
export function nearImplicit(raw: string): string | null {
  // Quotes, brackets, a trailing full stop or zero-width characters may wrap it. A payment link
  // (bitcoin:...?amount=) or text after a ? never carries a NEAR ID, so that gets no offer.
  const s = unwrap(raw);
  if (!/^[0-9a-f]{64}$/.test(s)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return onEd25519Curve(bytes) ? s : null;
}

export type Detection =
  | { ok: true; found: Detected }
  | { ok: false; secret: Secret }
  | { ok: false; reason: "empty" | "unknown" | "checksum" | "name" };

const HEX40 = /^0x[0-9a-fA-F]{40}$/;
const HEX64 = /^0x[0-9a-fA-F]{64}$/;
const BARE_HEX64 = /^[0-9a-fA-F]{64}$/;
const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

// Invisible characters that ride along when an address is copied from a web page or a chat.
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const WRAPPERS: Record<string, string> = {
  '"': '"', "'": "'", "`": "`", "(": ")", "[": "]", "<": ">", "\u201C": "\u201D", "\u2018": "\u2019",
};
// Payment URIs: BIP-21, EIP-681, Solana Pay, TON transfer links. "(?!:)" keeps a Canton party such as "ripple::1220..." whole.
const SCHEME = /^(?:(bitcoin|litecoin|dogecoin|zcash|ethereum|tron|solana|xrp|xrpl|ripple):(?!:)|ton:\/\/transfer\/)/i;
// Names that a naming service resolves to an address. This page has no resolver.
const NAME = /^([a-z0-9-]+\.)+(eth|sol|crypto|x|nft|wallet|bnb|arb|base|ton)$/i;
// A recovery-phrase word in any BIP-39 language. Chinese words are one character each.
const SEED_WORD = /^(\p{L}{2,}|\p{Script=Han})$/u;

const EXT_KEY_PREFIXES = ["xpub", "ypub", "zpub", "Ypub", "Zpub", "tpub", "upub", "vpub", "Ltub", "Mtub", "dgub"];
const EXT_PRV_PREFIXES = ["xprv", "yprv", "zprv", "Yprv", "Zprv", "tprv", "uprv", "vprv", "Ltpv", "Mtpv", "dgpv"];
// WIF version bytes: Bitcoin, Litecoin, Dogecoin.
const WIF_VERSIONS = [0x80, 0xb0, 0x9e];

/** The address inside a paste: without invisible characters, quotes, trailing punctuation or payment-URI parts. */
/** Pasted text with zero-width characters, trailing punctuation and one pair of quotes or brackets taken off. */
export function unwrap(raw: string): string {
  const s = stripTrailing(raw.replace(ZERO_WIDTH, "").trim());
  const close = WRAPPERS[s[0]];
  return close && s.length > 1 && s.endsWith(close) ? stripTrailing(s.slice(1, -1).trim()) : s;
}

export function normalize(raw: string): string {
  let s = unwrap(raw);
  const scheme = SCHEME.exec(s);
  if (scheme) s = s.slice(scheme[0].length);
  s = s.split("?")[0];
  // EIP-681: ethereum:[pay-]<address>[@chainId][/function]
  if (scheme?.[1]?.toLowerCase() === "ethereum") s = s.replace(/^pay-/i, "").split(/[@/]/)[0];
  if (s.startsWith("0X")) s = "0x" + s.slice(2);
  return s.trim();
}

const stripTrailing = (s: string) => s.replace(/[.,;:]+$/, "");

export async function detect(raw: string): Promise<Detection> {
  const pasted = raw.replace(ZERO_WIDTH, "").trim();
  if (!pasted) return { ok: false, reason: "empty" };
  const s = normalize(raw);

  // ---- 1. secrets: in the paste as it came, then in the cleaned-up form, which can only find more
  const secret = (await secretIn(pasted)) ?? (await secretIn(s));
  if (secret) return { ok: false, secret };
  if (!s) return { ok: false, reason: "empty" };

  // ---- 2. addresses
  if (NAME.test(s)) return { ok: false, reason: "name" };
  if (HEX40.test(s)) {
    const body = s.slice(2);
    const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
    if (mixed && eip55(body) !== body) return { ok: false, reason: "checksum" };
    return {
      ok: true,
      found: {
        chain: "evm", kind: "account", address: "0x" + body.toLowerCase(),
        label: "Ethereum or another EVM chain (0x)",
        note: mixed ? undefined : "Single case, so its checksum cannot catch a typo. Check it against your wallet.",
      },
    };
  }
  if (HEX64.test(s)) {
    // A private key can have this shape too, so this never goes to the network.
    return {
      ok: true,
      found: {
        chain: "sui", kind: "account", address: s.toLowerCase(), label: "Sui (0x, 64 hex digits)",
        note: "A private key has this same shape. If you pasted a private key, it did not leave this page, but treat it as seen and move the funds.",
      },
    };
  }

  const lower = s.toLowerCase();
  if (lower.startsWith("bc1")) {
    const w = segwitDecode(s, "bc");
    if (!w) return { ok: false, reason: "checksum" };
    return { ok: true, found: btcSegwit("btc", "Bitcoin", w.version, w.program.length, lower) };
  }
  if (lower.startsWith("ltcmweb1")) {
    if (!bech32Decode(s, 200)) return { ok: false, reason: "checksum" };
    return { ok: true, found: { chain: "ltc", kind: "mweb", address: lower, label: "Litecoin MWEB (ltcmweb1)" } };
  }
  if (lower.startsWith("ltc1")) {
    const w = segwitDecode(s, "ltc");
    if (!w) return { ok: false, reason: "checksum" };
    return { ok: true, found: btcSegwit("ltc", "Litecoin", w.version, w.program.length, lower) };
  }
  if (lower.startsWith("bitcoincash:") || /^[qpzr][02-9ac-hj-np-z]{41}$/.test(lower)) {
    const c = cashaddrDecode(s);
    if (!c) return { ok: false, reason: "checksum" };
    if (c.type > 3) return { ok: false, reason: "unknown" };
    const p2sh = (c.type & 1) === 1;
    const token = c.type >= 2;
    const letter = token ? (p2sh ? "r" : "z") : (p2sh ? "p" : "q");
    return {
      ok: true,
      found: {
        chain: "bch", kind: p2sh ? "p2sh" : "p2pkh",
        // Explorers index the q/p form only; the token-aware z/r form of the same hash holds the same coins.
        address: cashaddrEncode("bitcoincash", c.type & 1, c.hash),
        label: token ? `Bitcoin Cash, token-aware CashAddr (${letter})` : `Bitcoin Cash, CashAddr (${letter})`,
        note: token ? "Looked up as its standard q/p form, which holds the same coins." : undefined,
      },
    };
  }
  if (lower.startsWith("addr1") || lower.startsWith("stake1")) {
    const d = bech32Decode(s, 130);
    if (!d) return { ok: false, reason: "checksum" };
    const stake = d.hrp === "stake";
    return {
      ok: true,
      found: { chain: "ada", kind: stake ? "stake" : "shelley", address: lower, label: stake ? "Cardano stake address (stake1)" : "Cardano address (addr1)" },
    };
  }
  if (lower.startsWith("zs1") || lower.startsWith("u1")) {
    const d = bech32Decode(s, 1100);
    if (!d || !(d.hrp === "zs" || d.hrp === "u")) return { ok: false, reason: "checksum" };
    const unified = d.hrp === "u";
    return {
      ok: true,
      found: { chain: "zec", kind: unified ? "unified" : "sapling", address: lower, label: unified ? "Zcash unified address (u1)" : "Zcash Sapling shielded address (zs1)" },
    };
  }
  const avax = /^([xp])-(avax1[02-9ac-hj-np-z]+)$/i.exec(s);
  if (avax) {
    const d = bech32Decode(avax[2]);
    if (!d || d.hrp !== "avax") return { ok: false, reason: "checksum" };
    const ch = avax[1].toUpperCase();
    return { ok: true, found: { chain: "avax-xp", kind: ch === "X" ? "x-chain" : "p-chain", address: `${ch}-${avax[2].toLowerCase()}`, label: `Avalanche ${ch}-Chain (${ch}-avax1)` } };
  }
  if (lower.startsWith("cro1")) {
    const d = bech32Decode(s);
    if (!d || d.hrp !== "cro") return { ok: false, reason: "checksum" };
    return { ok: true, found: { chain: "cro-pos", kind: "account", address: lower, label: "Cronos POS chain (cro1)" } };
  }
  if (/^0\.0\.\d+(-[a-z]{5})?$/.test(s))
    return { ok: true, found: { chain: "hbar", kind: "account", address: s.replace(/-[a-z]{5}$/, ""), label: "Hedera account (0.0.x)" } };
  // NEAR account IDs are 2 to 64 characters; a - or _ only joins two letters or digits (nearcore AccountId).
  // The endings are the top-level accounts that hand out names (each read on NEAR mainnet, 8 December 2026).
  if (s.length <= 64 && /^(?:(?:[a-z\d]+[-_])*[a-z\d]+\.)+(?:near|tg|sweat|aurora|kaiching)$/.test(s))
    return { ok: true, found: { chain: "near", kind: "named", address: s, label: "NEAR named account" } };
  // NEAR deterministic (NEP-616) and universal (NEP-655) account IDs: hashes, with no checksum.
  if (/^0s[0-9a-f]{40}$/.test(s))
    return { ok: true, found: { chain: "near", kind: "deterministic", address: s, label: "NEAR deterministic account (0s)", note: NO_CHECKSUM } };
  if (/^0u[0-9a-hjkmnp-tv-z]{51}[0g]$/.test(s))
    return { ok: true, found: { chain: "near", kind: "universal", address: s, label: "NEAR universal account (0u)", note: NO_CHECKSUM } };
  if (/^[A-Za-z0-9_-]+::1220[0-9a-f]{64}$/.test(s))
    return { ok: true, found: { chain: "canton", kind: "party", address: s, label: "Canton Network party ID" } };
  if (/^(0|-1):[0-9a-fA-F]{64}$/.test(s))
    return { ok: true, found: { chain: "ton", kind: "raw", address: s.toLowerCase(), label: "TON raw address" } };
  if (tonFriendly(s))
    return { ok: true, found: { chain: "ton", kind: "user-friendly", address: s, label: "TON address" } };
  if (/^G[A-Z2-7]{55}$/.test(s)) {
    const b = base32Decode(s);
    if (!b || b.length !== 35 || b[0] !== 6 << 3 || crc16xmodem(b.slice(0, 33)) !== (b[33] | (b[34] << 8)))
      return { ok: false, reason: "checksum" };
    return { ok: true, found: { chain: "xlm", kind: "account", address: s, label: "Stellar account (G...)" } };
  }
  if (/^[48][1-9A-HJ-NP-Za-km-z]{94}([1-9A-HJ-NP-Za-km-z]{11})?$/.test(s))
    return { ok: true, found: { chain: "xmr", kind: "address", address: s, label: "Monero address" } };

  if (s.startsWith("r") && /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(s)) {
    const body = await base58check(s, XRP_ALPHABET);
    if (body && body.length === 21 && body[0] === 0)
      return { ok: true, found: { chain: "xrp", kind: "account", address: s, label: "XRP Ledger account (r...)" } };
  }

  if (B58.test(s)) {
    const body = await base58check(s, BTC_ALPHABET);
    if (body) {
      const v = body[0];
      if (body.length === 21) {
        if (v === 0x00) return { ok: true, found: { chain: "btc", kind: "p2pkh", address: s, label: "Bitcoin, legacy (1...)", alsoValidOn: ["bch"] } };
        if (v === 0x05) return { ok: true, found: { chain: "btc", kind: "p2sh", address: s, label: "Bitcoin, script hash (3...)", alsoValidOn: ["bch", "ltc"] } };
        if (v === 0x30) return { ok: true, found: { chain: "ltc", kind: "p2pkh", address: s, label: "Litecoin, legacy (L...)" } };
        if (v === 0x32) return { ok: true, found: { chain: "ltc", kind: "p2sh", address: s, label: "Litecoin, script hash (M...)" } };
        if (v === 0x1e) return { ok: true, found: { chain: "doge", kind: "p2pkh", address: s, label: "Dogecoin (D...)" } };
        if (v === 0x16) return { ok: true, found: { chain: "doge", kind: "p2sh", address: s, label: "Dogecoin, script hash (A... or 9...)" } };
        if (v === 0x41) return { ok: true, found: { chain: "tron", kind: "account", address: s, label: "TRON account (T...)" } };
      }
      if (body.length === 22 && v === 0x1c && body[1] === 0xb8)
        return { ok: true, found: { chain: "zec", kind: "p2pkh", address: s, label: "Zcash transparent (t1...)" } };
      if (body.length === 22 && v === 0x1c && body[1] === 0xbd)
        return { ok: true, found: { chain: "zec", kind: "p2sh", address: s, label: "Zcash transparent, script hash (t3...)" } };
    }
    const bytes = base58Decode(s);
    if (bytes && s.length === 48 && s.startsWith("5") && bytes.length === 35 && bytes[0] === 42)
      return { ok: true, found: { chain: "tao", kind: "ss58", address: s, label: "Bittensor or another Substrate chain (5...)" } };
    if (bytes && bytes.length === 32 && s.length >= 32 && s.length <= 44)
      return onEd25519Curve(bytes)
        ? { ok: true, found: { chain: "sol", kind: "account", address: s, label: "Solana (base58, 32 bytes)" } }
        : { ok: true, found: { chain: "sol", kind: "program", address: s, label: "Solana program address (no key)", note: NO_CHECKSUM } };
    if (body === null && s.length >= 25 && s.length <= 35 && /^[13LMDA9tTr]/.test(s)) return { ok: false, reason: "checksum" };
  }
  return { ok: false, reason: "unknown" };
}

async function secretIn(s: string): Promise<Secret | null> {
  if (isSeed(s)) return "seed";
  // MetaMask exports a private key as 64 hex digits without 0x. A NEAR implicit account looks the same; the key wins.
  if (BARE_HEX64.test(s)) return "hex64";
  if (EXT_PRV_PREFIXES.some((p) => s.startsWith(p)) && s.length > 100) return "private-key";
  if (EXT_KEY_PREFIXES.some((p) => s.startsWith(p)) && s.length > 100) return "extended-key";
  if (B58.test(s) && (s.length === 51 || s.length === 52)) {
    const body = await base58check(s);
    if (body && WIF_VERSIONS.includes(body[0]) && (body.length === 33 || body.length === 34)) return "private-key";
  }
  if (B58.test(s) && s.length >= 86 && s.length <= 90 && base58Decode(s)?.length === 64)
    return "private-key"; // a Solana keypair
  // A Solana keypair file (or any raw key) as a JSON list of 32 or 64 bytes.
  // Read the list by hand: JSON.parse would throw on a zero-padded byte such as 007.
  const bytes = /^\[\s*\d{1,3}(\s*,\s*\d{1,3})*\s*\]$/.test(s) ? s.slice(1, -1).split(",").map((x) => Number(x.trim())) : null;
  if (bytes && (bytes.length === 32 || bytes.length === 64) && bytes.every((b) => b <= 255)) return "private-key";
  // An XRP Ledger secret: s... in the XRP alphabet with a valid checksum (sEd... for Ed25519).
  if (/^s[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(s) && (await base58check(s, XRP_ALPHABET))) return "private-key";
  // A Stellar secret seed: S followed by 55 base32 characters.
  if (/^S[A-Z2-7]{55}$/.test(s)) return "private-key";
  // NEAR's key format. ed25519: a 64-byte secret, a 32-byte public key. secp256k1: the other way round
  // (a 32- or 96-byte secret, a 64-byte public key). Public keys fall through.
  const near = /^(ed25519|secp256k1):([1-9A-HJ-NP-Za-km-z]+)$/.exec(s);
  const nearLen = near ? (base58Decode(near[2])?.length ?? 0) : 0;
  if (near && (near[1] === "ed25519" ? nearLen >= 64 : nearLen === 32 || nearLen === 96)) return "private-key";
  // ML-DSA-65 on NEAR: a 32-byte seed or a 4032-byte expanded secret key. The public key is 1952 bytes.
  const pq = /^ml-dsa-65:([1-9A-HJ-NP-Za-km-z]{32,5600})$/.exec(s);
  if (pq && [32, 4032].includes(base58Decode(pq[1])?.length ?? 0)) return "private-key";
  // Wallet exports: Sui (suiprivkey1...), Avalanche X/P (PrivateKey-...), Cardano bech32 secret keys (..._sk1, ..._xsk1).
  if (/^suiprivkey1[02-9ac-hj-np-z]{20,}$/i.test(s) || /^PrivateKey-[1-9A-HJ-NP-Za-km-z]{20,}$/.test(s)) return "private-key";
  if (/^[a-z0-9_]+_x?sk1[02-9ac-hj-np-z]{20,}$/.test(s)) return "private-key";
  // PKCS#8 DER private keys (Hedera portal, HashPack: Ed25519 302e..., ECDSA 3030...) and Aptos (AIP-80).
  if (/^(0x)?30(2e|30)020100300[57]06[0-9a-f]+04220420[0-9a-f]{64}$/i.test(s)) return "private-key";
  if (/^(ed25519|secp256k1)-priv-0x[0-9a-f]{64}$/i.test(s)) return "private-key";
  return null;
}

/** 11 to 25 words in any language, however the wallet listed them: numbered, one per line, comma-separated. */
function isSeed(s: string): boolean {
  // NFC: an accented or kana word pasted in decomposed form carries combining marks, which are not letters.
  const words = s.normalize("NFC").split(/[\s,;]+/u)
    .map((w) => w.replace(/^\d+[.):]?/u, "")) // list numbers: "1.", "1)", "01", also "1.word"
    .filter(Boolean);
  const last = words.length - 1;
  if (last >= 0) words[last] = words[last].replace(/\.$/u, "");
  return words.length >= 11 && words.length <= 25 && words.every((w) => SEED_WORD.test(w));
}

/** TON user-friendly form: tag 0x11 or 0x51 (no 0x80 testnet flag), workchain 0 or -1, CRC16. */
function tonFriendly(s: string): boolean {
  if (!/^[A-Za-z0-9_-]{48}$/.test(s) && !/^[A-Za-z0-9+/]{48}$/.test(s)) return false;
  const b = base64Decode(s);
  return !!b && b.length === 36 && (b[0] & 0x3f) === 0x11 && !(b[0] & 0x80) && (b[1] === 0x00 || b[1] === 0xff) &&
    crc16xmodem(b.slice(0, 34)) === ((b[34] << 8) | b[35]);
}

function btcSegwit(chain: "btc" | "ltc", name: string, version: number, len: number, address: string): Detected {
  const p = chain === "btc" ? "bc1" : "ltc1";
  if (version === 0 && len === 20) return { chain, kind: "p2wpkh", address, label: `${name}, native SegWit (${p}q)` };
  if (version === 0) return { chain, kind: "p2wsh", address, label: `${name}, SegWit script (${p}q, long)` };
  if (version === 1 && len === 32) return { chain, kind: "p2tr", address, label: `${name}, Taproot (${p}p)` };
  return { chain, kind: `witness-v${version}`, address, label: `${name}, SegWit version ${version}` };
}
