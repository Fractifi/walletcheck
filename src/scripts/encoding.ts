// Address encodings the key check needs, written out so the page loads no library.
// Every decoder returns null on anything malformed: a checksum that fails means a typo,
// and a typo would send the visitor's lookup to somebody else's address.

export const BTC_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const XRP_ALPHABET = "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz";

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

// ---------------------------------------------------------------- RIPEMD-160 (an XRPL account ID is
// RIPEMD-160 of SHA-256 of its master public key; WebCrypto has no RIPEMD-160)

const RMD_R = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 7, 4, 13, 1, 10, 6, 15, 3, 12, 0, 9, 5, 2, 14, 11, 8,
  3, 10, 14, 4, 9, 15, 8, 1, 2, 7, 0, 6, 13, 11, 5, 12, 1, 9, 11, 10, 0, 8, 12, 4, 13, 3, 7, 15, 14, 5, 6, 2,
  4, 0, 5, 9, 7, 12, 2, 10, 14, 1, 3, 8, 11, 6, 15, 13];
const RMD_RP = [
  5, 14, 7, 0, 9, 2, 11, 4, 13, 6, 15, 8, 1, 10, 3, 12, 6, 11, 3, 7, 0, 13, 5, 10, 14, 15, 8, 12, 4, 9, 1, 2,
  15, 5, 1, 3, 7, 14, 6, 9, 11, 8, 12, 2, 10, 0, 4, 13, 8, 6, 4, 1, 3, 11, 15, 0, 5, 12, 2, 13, 9, 7, 10, 14,
  12, 15, 10, 4, 1, 5, 8, 7, 6, 2, 13, 14, 0, 3, 9, 11];
const RMD_S = [
  11, 14, 15, 12, 5, 8, 7, 9, 11, 13, 14, 15, 6, 7, 9, 8, 7, 6, 8, 13, 11, 9, 7, 15, 7, 12, 15, 9, 11, 7, 13, 12,
  11, 13, 6, 7, 14, 9, 13, 15, 14, 8, 13, 6, 5, 12, 7, 5, 11, 12, 14, 15, 14, 15, 9, 8, 9, 14, 5, 6, 8, 6, 5, 12,
  9, 15, 5, 11, 6, 8, 13, 12, 5, 12, 13, 14, 11, 8, 5, 6];
const RMD_SP = [
  8, 9, 9, 11, 13, 15, 15, 5, 7, 7, 8, 11, 14, 14, 12, 6, 9, 13, 15, 7, 12, 8, 9, 11, 7, 7, 12, 7, 6, 15, 13, 11,
  9, 7, 15, 11, 8, 6, 6, 14, 12, 13, 5, 14, 13, 13, 7, 5, 15, 5, 8, 11, 14, 14, 6, 14, 6, 9, 12, 9, 12, 5, 15, 8,
  8, 5, 12, 9, 12, 5, 14, 6, 8, 13, 6, 5, 15, 13, 11, 11];
const RMD_K = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
const RMD_KP = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];

function rmdF(j: number, x: number, y: number, z: number): number {
  if (j < 16) return x ^ y ^ z;
  if (j < 32) return (x & y) | (~x & z);
  if (j < 48) return (x | ~y) ^ z;
  if (j < 64) return (x & z) | (y & ~z);
  return x ^ (y | ~z);
}

const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n));

export function ripemd160(msg: Uint8Array): Uint8Array {
  const len = msg.length;
  const padded = new Uint8Array((((len + 8) >> 6) + 1) << 6);
  padded.set(msg);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (len * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(len / 0x20000000), true);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const x = new Array<number>(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) x[i] = view.getUint32(off + 4 * i, true);
    let [a, b, c, d, e] = h, [ap, bp, cp, dp, ep] = h;
    for (let j = 0; j < 80; j++) {
      const r = j >> 4;
      let t = (rol((a + rmdF(j, b, c, d) + x[RMD_R[j]] + RMD_K[r]) | 0, RMD_S[j]) + e) | 0;
      a = e; e = d; d = rol(c, 10); c = b; b = t;
      t = (rol((ap + rmdF(79 - j, bp, cp, dp) + x[RMD_RP[j]] + RMD_KP[r]) | 0, RMD_SP[j]) + ep) | 0;
      ap = ep; ep = dp; dp = rol(cp, 10); cp = bp; bp = t;
    }
    const t = (h[1] + c + dp) | 0;
    h[1] = (h[2] + d + ep) | 0;
    h[2] = (h[3] + e + ap) | 0;
    h[3] = (h[4] + a + bp) | 0;
    h[4] = (h[0] + b + cp) | 0;
    h[0] = t;
  }
  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  h.forEach((w, i) => ov.setUint32(4 * i, w >>> 0, true));
  return out;
}

// ---------------------------------------------------------------- base58

export function base58Decode(s: string, alphabet = BTC_ALPHABET): Uint8Array | null {
  if (!s) return null;
  let n = 0n;
  for (const ch of s) {
    const i = alphabet.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const out: number[] = [];
  while (n > 0n) {
    out.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const ch of s) {
    if (ch !== alphabet[0]) break;
    out.unshift(0);
  }
  return new Uint8Array(out);
}

/** Base58 with a 4-byte double-SHA-256 checksum. Returns the body (version bytes + payload). */
export async function base58check(s: string, alphabet = BTC_ALPHABET): Promise<Uint8Array | null> {
  const raw = base58Decode(s, alphabet);
  if (!raw || raw.length < 5) return null;
  const body = raw.slice(0, -4);
  const sum = (await sha256(await sha256(body))).slice(0, 4);
  return equal(sum, raw.slice(-4)) ? body : null;
}

// ---------------------------------------------------------------- bech32 / bech32m (BIP-173, BIP-350)

const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const B32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const BECH32M_CONST = 0x2bc830a3;

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= B32_GEN[i];
  }
  return chk;
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (const c of hrp) out.push(c.charCodeAt(0) >> 5);
  out.push(0);
  for (const c of hrp) out.push(c.charCodeAt(0) & 31);
  return out;
}

export interface Bech32 {
  hrp: string;
  words: number[];
  variant: "bech32" | "bech32m";
}

/** limit: 90 for segwit (BIP-173); Cardano and Zcash shielded addresses are longer. */
export function bech32Decode(s: string, limit = 90): Bech32 | null {
  if (s.length < 8 || s.length > limit) return null;
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const str = s.toLowerCase();
  const pos = str.lastIndexOf("1");
  if (pos < 1 || pos + 7 > str.length) return null;
  const hrp = str.slice(0, pos);
  for (const c of hrp) {
    const code = c.charCodeAt(0);
    if (code < 33 || code > 126) return null;
  }
  const data: number[] = [];
  for (const c of str.slice(pos + 1)) {
    const v = B32.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  const pm = bech32Polymod([...hrpExpand(hrp), ...data]);
  const variant = pm === 1 ? "bech32" : pm === BECH32M_CONST ? "bech32m" : null;
  if (!variant) return null;
  return { hrp, words: data.slice(0, -6), variant };
}

export function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const v of data) {
    if (v < 0 || v >> from) return null;
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
    acc &= (1 << bits) - 1;
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv)) {
    return null;
  }
  return out;
}

export interface Segwit {
  version: number;
  program: Uint8Array;
}

/** A segwit address for the given HRP (bc, ltc, ...), with the BIP-350 variant rules. */
export function segwitDecode(s: string, hrp: string): Segwit | null {
  const d = bech32Decode(s);
  if (!d || d.hrp !== hrp || d.words.length < 1) return null;
  const version = d.words[0];
  if (version > 16) return null;
  const prog = convertBits(d.words.slice(1), 5, 8, false);
  if (!prog || prog.length < 2 || prog.length > 40) return null;
  if (version === 0 && prog.length !== 20 && prog.length !== 32) return null;
  if ((version === 0) !== (d.variant === "bech32")) return null;
  return { version, program: new Uint8Array(prog) };
}

// ---------------------------------------------------------------- CashAddr (Bitcoin Cash)

const CASH_GEN = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];

function cashPolymod(values: number[]): bigint {
  let c = 1n;
  for (const d of values) {
    const c0 = c >> 35n;
    c = ((c & 0x07ffffffffn) << 5n) ^ BigInt(d);
    for (let i = 0; i < 5; i++) if ((c0 >> BigInt(i)) & 1n) c ^= CASH_GEN[i];
  }
  return c ^ 1n;
}

export interface CashAddr {
  /** 0 P2PKH, 1 P2SH; 2 and 3 are the token-aware forms of the same. */
  type: number;
  hash: Uint8Array;
}

export function cashaddrDecode(input: string, prefix = "bitcoincash"): CashAddr | null {
  if (input !== input.toLowerCase() && input !== input.toUpperCase()) return null;
  let s = input.toLowerCase();
  if (s.includes(":")) {
    const [p, rest] = s.split(":");
    if (p !== prefix || !rest) return null;
    s = rest;
  }
  const words: number[] = [];
  for (const c of s) {
    const v = B32.indexOf(c);
    if (v < 0) return null;
    words.push(v);
  }
  if (words.length < 9) return null;
  const pre = [...prefix].map((c) => c.charCodeAt(0) & 31);
  if (cashPolymod([...pre, 0, ...words]) !== 0n) return null;
  const bytes = convertBits(words.slice(0, -8), 5, 8, false);
  if (!bytes || bytes.length < 1) return null;
  const versionByte = bytes[0];
  const hash = new Uint8Array(bytes.slice(1));
  const sizes = [20, 24, 28, 32, 40, 48, 56, 64];
  if (versionByte & 0x80 || hash.length !== sizes[versionByte & 7]) return null;
  return { type: (versionByte >> 3) & 0x0f, hash };
}

/** The inverse of cashaddrDecode: lower case, with the prefix. */
export function cashaddrEncode(prefix: string, type: number, hash: Uint8Array): string {
  const size = [20, 24, 28, 32, 40, 48, 56, 64].indexOf(hash.length);
  if (size < 0 || type < 0 || type > 15) throw new RangeError(`no CashAddr for type ${type} with a ${hash.length}-byte hash`);
  const words = convertBits([(type << 3) | size, ...hash], 8, 5, true)!;
  const pre = [...prefix].map((c) => c.charCodeAt(0) & 31);
  const pm = cashPolymod([...pre, 0, ...words, 0, 0, 0, 0, 0, 0, 0, 0]);
  const sum = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => Number((pm >> BigInt(5 * (7 - i))) & 31n));
  return prefix + ":" + [...words, ...sum].map((w) => B32[w]).join("");
}

// ---------------------------------------------------------------- Keccak-256 (EIP-55)

const MASK64 = (1n << 64n) - 1n;
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
// ROT[x][y], the rho offsets.
const ROT = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

const rotl = (v: bigint, n: number) =>
  n === 0 ? v : ((v << BigInt(n)) | (v >> BigInt(64 - n))) & MASK64;

function keccakF(a: bigint[]): void {
  for (let round = 0; round < 24; round++) {
    const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y++) a[x + 5 * y] ^= d;
    }
    const b = new Array<bigint>(25).fill(0n);
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(a[x + 5 * y], ROT[x][y]);
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++)
        a[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & MASK64 & b[((x + 2) % 5) + 5 * y]);
    a[0] ^= RC[round];
  }
}

/** Keccak-256 as Ethereum uses it (the original 0x01 padding, not SHA3-256). */
export function keccak256(msg: Uint8Array): Uint8Array {
  const rate = 136;
  const padded = new Uint8Array(Math.ceil((msg.length + 1) / rate) * rate);
  padded.set(msg);
  padded[msg.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const a = new Array<bigint>(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let j = 7; j >= 0; j--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + j]);
      a[i] ^= lane;
    }
    keccakF(a);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 8; j++) out[i * 8 + j] = Number((a[i] >> BigInt(8 * j)) & 0xffn);
  return out;
}

/** The EIP-55 mixed-case form of a 40-hex-digit address (no 0x). */
export function eip55(addrHex: string): string {
  const lower = addrHex.toLowerCase();
  const h = hex(keccak256(new TextEncoder().encode(lower)));
  let out = "";
  for (let i = 0; i < lower.length; i++)
    out += parseInt(h[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

// ---------------------------------------------------------------- CRC16-XModem, base32, base64

export function crc16xmodem(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function base32Decode(s: string): Uint8Array | null {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const words: number[] = [];
  for (const c of s) {
    const v = A.indexOf(c);
    if (v < 0) return null;
    words.push(v);
  }
  const bytes = convertBits(words, 5, 8, false);
  return bytes ? new Uint8Array(bytes) : null;
}

/** Standard or URL-safe base64, no padding needed. */
export function base64Decode(s: string): Uint8Array | null {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const t = s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const words: number[] = [];
  for (const c of t) {
    const v = A.indexOf(c);
    if (v < 0) return null;
    words.push(v);
  }
  const bytes = convertBits(words, 6, 8, false);
  return bytes ? new Uint8Array(bytes) : null;
}

// ---------------------------------------------------------------- encoders
// The same Bitcoin key has a legacy (1...) and a native SegWit (bc1q...) address with the same
// 20-byte hash, so a spend from either exposes both. The check looks up both forms.

export async function base58checkEncode(body: Uint8Array, alphabet = BTC_ALPHABET): Promise<string> {
  const sum = (await sha256(await sha256(body))).slice(0, 4);
  const all = new Uint8Array([...body, ...sum]);
  let n = 0n;
  for (const b of all) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = alphabet[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of all) {
    if (b !== 0) break;
    out = alphabet[0] + out;
  }
  return out;
}

export function bech32Encode(hrp: string, words: number[], variant: "bech32" | "bech32m" = "bech32"): string {
  const pm = bech32Polymod([...hrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ (variant === "bech32m" ? BECH32M_CONST : 1);
  const sum = [0, 1, 2, 3, 4, 5].map((i) => (pm >>> (5 * (5 - i))) & 31);
  return hrp + "1" + [...words, ...sum].map((w) => B32[w]).join("");
}

export function segwitEncode(hrp: string, version: number, program: Uint8Array): string {
  const words = [version, ...(convertBits(Array.from(program), 8, 5, true) ?? [])];
  return bech32Encode(hrp, words, version === 0 ? "bech32" : "bech32m");
}

// ---------------------------------------------------------------- Ed25519 points

const ED_P = 2n ** 255n - 19n;
const modPow = (b: bigint, e: bigint): bigint => {
  let r = 1n;
  for (b %= ED_P; e > 0n; e >>= 1n, b = (b * b) % ED_P) if (e & 1n) r = (r * b) % ED_P;
  return r;
};
const ED_D = (((-121665n * modPow(121666n, ED_P - 2n)) % ED_P) + ED_P) % ED_P;

/**
 * Whether 32 bytes decode to a point on the Ed25519 curve, as Solana decides it (curve25519-dalek's
 * decompress: y is reduced, and x^2 = (y^2 - 1) / (d y^2 + 1) must be a square). A Solana
 * program-derived address is chosen off the curve, so no private key exists for it.
 */
export function onEd25519Curve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  y %= ED_P;
  const y2 = (y * y) % ED_P;
  const x2 = (((y2 - 1n + ED_P) % ED_P) * modPow((ED_D * y2 + 1n) % ED_P, ED_P - 2n)) % ED_P;
  return x2 === 0n || modPow(x2, (ED_P - 1n) / 2n) === 1n;
}
