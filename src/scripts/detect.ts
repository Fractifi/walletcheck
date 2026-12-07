// Works out what a pasted string is, without the network. Two jobs, in this order:
// 1. Refuse secrets. A recovery phrase, a private key or an extended key never goes
//    anywhere, and the visitor is told why.
// 2. Name the chain and the address type, with the checksum verified where the format
//    has one, so a typo never turns into a lookup of a stranger's address.
import {
  BTC_ALPHABET, XRP_ALPHABET, base58Decode, base58check, bech32Decode, segwitDecode,
  cashaddrDecode, eip55, crc16xmodem, base32Decode, base64Decode,
} from "./encoding.ts";

export type ChainId =
  | "btc" | "ltc" | "doge" | "bch" | "zec" | "evm" | "tron" | "xrp" | "sol" | "xlm"
  | "near" | "sui" | "ton" | "ada" | "hbar" | "tao" | "xmr" | "canton" | "avax-xp" | "cro-pos";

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

export type Secret = "seed" | "private-key" | "extended-key";

export type Detection =
  | { ok: true; found: Detected }
  | { ok: false; secret: Secret }
  | { ok: false; reason: "empty" | "unknown" | "checksum" };

const HEX40 = /^0x[0-9a-fA-F]{40}$/;
const HEX64 = /^(0x)?[0-9a-fA-F]{64}$/;
const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

const EXT_KEY_PREFIXES = ["xpub", "ypub", "zpub", "Ypub", "Zpub", "tpub", "upub", "vpub", "Ltub", "Mtub", "dgub"];
const EXT_PRV_PREFIXES = ["xprv", "yprv", "zprv", "Yprv", "Zprv", "tprv", "uprv", "vprv", "Ltpv", "Mtpv", "dgpv"];
// WIF version bytes: Bitcoin, Litecoin, Dogecoin.
const WIF_VERSIONS = [0x80, 0xb0, 0x9e];

export async function detect(raw: string): Promise<Detection> {
  const s = raw.trim();
  if (!s) return { ok: false, reason: "empty" };

  // ---- 1. secrets
  const words = s.toLowerCase().split(/\s+/);
  if (words.length >= 12 && words.length <= 24 && words.every((w) => /^[a-z]{3,8}$/.test(w)))
    return { ok: false, secret: "seed" };
  if (EXT_PRV_PREFIXES.some((p) => s.startsWith(p)) && s.length > 100) return { ok: false, secret: "private-key" };
  if (EXT_KEY_PREFIXES.some((p) => s.startsWith(p)) && s.length > 100) return { ok: false, secret: "extended-key" };
  if (B58.test(s) && (s.length === 51 || s.length === 52)) {
    const body = await base58check(s);
    if (body && WIF_VERSIONS.includes(body[0]) && (body.length === 33 || body.length === 34))
      return { ok: false, secret: "private-key" };
  }
  if (B58.test(s) && s.length >= 86 && s.length <= 90 && base58Decode(s)?.length === 64)
    return { ok: false, secret: "private-key" }; // a Solana keypair

  // ---- 2. addresses
  if (HEX40.test(s)) {
    const body = s.slice(2);
    const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
    if (mixed && eip55(body) !== body) return { ok: false, reason: "checksum" };
    return {
      ok: true,
      found: {
        chain: "evm", kind: "account", address: "0x" + body.toLowerCase(),
        label: "Ethereum or another EVM chain (0x)",
        note: mixed ? undefined : "All lower case, so its checksum cannot be confirmed. Compare it with your wallet character by character.",
      },
    };
  }
  if (HEX64.test(s)) {
    // 64 hex digits is also what a raw private key looks like, so this never goes to the network.
    const sui = s.startsWith("0x");
    return {
      ok: true,
      found: {
        chain: sui ? "sui" : "near", kind: sui ? "account" : "implicit",
        address: s.toLowerCase(),
        label: sui ? "Sui (0x, 64 hex digits)" : "NEAR implicit account (64 hex digits)",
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
  if (lower.startsWith("bitcoincash:") || /^[qp][02-9ac-hj-np-z]{41}$/.test(lower)) {
    const c = cashaddrDecode(s);
    if (!c) return { ok: false, reason: "checksum" };
    const p2sh = c.type === 1 || c.type === 3;
    const addr = lower.startsWith("bitcoincash:") ? lower : "bitcoincash:" + lower;
    return {
      ok: true,
      found: { chain: "bch", kind: p2sh ? "p2sh" : "p2pkh", address: addr, label: `Bitcoin Cash, CashAddr (${p2sh ? "p" : "q"})` },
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
  if (/^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.(near|tg)$/.test(s))
    return { ok: true, found: { chain: "near", kind: "named", address: s, label: "NEAR named account" } };
  if (/^[A-Za-z0-9_-]+::1220[0-9a-f]{64}$/.test(s))
    return { ok: true, found: { chain: "canton", kind: "party", address: s, label: "Canton Network party ID" } };
  if (/^-?\d+:[0-9a-fA-F]{64}$/.test(s))
    return { ok: true, found: { chain: "ton", kind: "raw", address: s.toLowerCase(), label: "TON raw address" } };
  if (/^[A-Za-z0-9_-]{48}$/.test(s) || /^[A-Za-z0-9+/]{48}$/.test(s)) {
    const b = base64Decode(s);
    if (b && b.length === 36 && (crc16xmodem(b.slice(0, 34)) === ((b[34] << 8) | b[35])))
      return { ok: true, found: { chain: "ton", kind: "user-friendly", address: s, label: "TON address" } };
  }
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
      return { ok: true, found: { chain: "sol", kind: "account", address: s, label: "Solana (base58, 32 bytes)" } };
    if (body === null && s.length >= 25 && s.length <= 35 && /^[13LMDA9tTr]/.test(s)) return { ok: false, reason: "checksum" };
  }
  return { ok: false, reason: "unknown" };
}

function btcSegwit(chain: "btc" | "ltc", name: string, version: number, len: number, address: string): Detected {
  const p = chain === "btc" ? "bc1" : "ltc1";
  if (version === 0 && len === 20) return { chain, kind: "p2wpkh", address, label: `${name}, native SegWit (${p}q)` };
  if (version === 0) return { chain, kind: "p2wsh", address, label: `${name}, SegWit script (${p}q, long)` };
  if (version === 1 && len === 32) return { chain, kind: "p2tr", address, label: `${name}, Taproot (${p}p)` };
  return { chain, kind: `witness-v${version}`, address, label: `${name}, SegWit version ${version}` };
}
