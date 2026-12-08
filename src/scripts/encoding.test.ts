// node --test src/scripts/walletcheck/*.test.ts   (Node 22.18+ strips the types itself)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base58check, bech32Decode, segwitDecode, cashaddrDecode, keccak256, eip55,
  crc16xmodem, base32Decode, hex, base58checkEncode, segwitEncode, ripemd160, onEd25519Curve, base58Decode,
} from "./encoding.ts";
import { createHash, randomBytes, generateKeyPairSync } from "node:crypto";

test("base58check: genesis address decodes, a one-letter typo does not", async () => {
  const body = await base58check("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa");
  assert.ok(body);
  assert.equal(body[0], 0x00);
  assert.equal(hex(body.slice(1)), "62e907b15cbf27d5425399ebf6f0fb50ebb88f18");
  assert.equal(await base58check("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"), null);
});

test("bech32 / bech32m: BIP-173 and BIP-350 vectors", () => {
  assert.equal(bech32Decode("A12UEL5L")?.variant, "bech32");
  assert.equal(bech32Decode("abcdef1qpzry9x8gf2tvdw0s3jn54khce6mua7lmqqqxw")?.hrp, "abcdef");
  const v0 = segwitDecode("BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4", "bc");
  assert.equal(v0?.version, 0);
  assert.equal(hex(v0!.program), "751e76e8199196d454941c45d1b3a323f1433bd6");
  const v1 = segwitDecode("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", "bc");
  assert.equal(v1?.version, 1);
  assert.equal(v1?.program.length, 32);
  // v1 with the old bech32 checksum, and v0 with a 16-byte program: both invalid.
  assert.equal(segwitDecode("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd", "bc"), null);
  assert.equal(segwitDecode("BC1QR508D6QEJXTDG4Y5R3ZARVARYV98GJ9P", "bc"), null);
  // Mixed case is invalid, and the HRP has to match.
  assert.equal(bech32Decode("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3T4"), null);
  assert.equal(segwitDecode("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "ltc"), null);
});

test("cashaddr: spec vectors for P2PKH and P2SH, with and without prefix", () => {
  const pkh = cashaddrDecode("bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2");
  assert.equal(pkh?.type, 0);
  assert.equal(hex(pkh!.hash), "f5bf48b397dae70be82b3cca4793f8eb2b6cdac9");
  assert.equal(cashaddrDecode("qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg2")?.type, 0);
  assert.equal(cashaddrDecode("bchtest:pr6m7j9njldwwzlg9v7v53unlr4jkmx6eyvwc0uz5t", "bchtest")?.type, 1);
  // The checksum covers the prefix: a testnet address is not a mainnet one.
  assert.equal(cashaddrDecode("pr6m7j9njldwwzlg9v7v53unlr4jkmx6eyvwc0uz5t"), null);
  assert.equal(cashaddrDecode("bitcoincash:qr6m7j9njldwwzlg9v7v53unlr4jkmx6eylep8ekg3"), null);
});

test("keccak256 and EIP-55 vectors", () => {
  assert.equal(hex(keccak256(new Uint8Array())), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(hex(keccak256(new TextEncoder().encode("abc"))), "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  // Longer than one 136-byte block.
  assert.equal(hex(keccak256(new Uint8Array(200))).length, 64);
  for (const a of [
    "5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
    "fB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
    "dbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB",
    "D1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb",
  ]) assert.equal(eip55(a.toLowerCase()), a);
});

test("crc16-xmodem and Stellar StrKey", () => {
  assert.equal(crc16xmodem(new TextEncoder().encode("123456789")), 0x31c3);
  const raw = base32Decode("GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ")!;
  assert.equal(raw.length, 35);
  assert.equal(raw[0], 6 << 3);
  const crc = crc16xmodem(raw.slice(0, 33));
  assert.equal(raw[33] | (raw[34] << 8), crc);
});

test("encoders round-trip: the legacy and SegWit forms of one key hash", async () => {
  const h = (await base58check("1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH"))!.slice(1);
  assert.equal(hex(h), "751e76e8199196d454941c45d1b3a323f1433bd6");
  assert.equal(segwitEncode("bc", 0, h), "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4");
  assert.equal(await base58checkEncode(new Uint8Array([0, ...h])), "1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH");
  assert.equal(segwitEncode("bc", 1, segwitDecode("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0", "bc")!.program),
    "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0");
});

test("ripemd160: the published vectors, and node's own on random inputs of every padding length", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  assert.equal(hex(ripemd160(enc(""))), "9c1185a5c5e9fc54612808977ee8f548b2258d31");
  assert.equal(hex(ripemd160(enc("abc"))), "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc");
  assert.equal(hex(ripemd160(enc("message digest"))), "5d0689ef49d2fae572b881b123a85ffa21595f36");
  assert.equal(hex(ripemd160(enc("1234567890".repeat(8)))), "9b752e45573d4b39f4dbd3323cab82bf63326bfb");
  for (let n = 0; n < 200; n++) {
    const m = randomBytes(n);
    assert.equal(hex(ripemd160(m)), createHash("ripemd160").update(m).digest("hex"), `length ${n}`);
  }
});

// RFC 8032 5.1.3 decoding, written the other way (a square root, then a check), as an independent oracle.
function rfcOnCurve(b: Uint8Array): boolean {
  const p = 2n ** 255n - 19n;
  const pw = (x: bigint, e: bigint) => { let r = 1n; x %= p; for (; e > 0n; e >>= 1n, x = (x * x) % p) if (e & 1n) r = (r * x) % p; return r; };
  const d = (((-121665n * pw(121666n, p - 2n)) % p) + p) % p;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i] & 0x7f : b[i]);
  y %= p;
  const u = (y * y - 1n + p) % p, v = (d * y * y + 1n) % p;
  const x = (u * pw(v, 3n) % p) * pw(u * pw(v, 7n) % p, (p - 5n) / 8n) % p;
  const vx2 = (v * x * x) % p;
  return vx2 === u || vx2 === (p - u) % p;
}

test("Ed25519 points: real keys are on the curve, about half of random strings are not, as RFC 8032 decides", () => {
  for (let i = 0; i < 40; i++) {
    const x = generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x!;
    assert.equal(onEd25519Curve(Buffer.from(x, "base64url")), true);
  }
  let off = 0;
  for (let i = 0; i < 400; i++) {
    const b = randomBytes(32);
    assert.equal(onEd25519Curve(b), rfcOnCurve(b), hex(b));
    if (!onEd25519Curve(b)) off++;
  }
  assert.ok(off > 120 && off < 280, `${off} of 400 off the curve`);
  assert.equal(onEd25519Curve(new Uint8Array(31)), false);
});

test("Ed25519 points: a real Solana wallet is on the curve, and its token account (a program-derived address) is not", async () => {
  // Read on Solana mainnet, 8 December 2026: the USDC token accounts of wallet 9WzDX...WWM.
  const wallet = base58Decode("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM")!;
  const accounts = ["3hNzYSQs2ziFhnXYzxNqQ1HGnW8pQs9Gf4KfoRErfw9i", "4YQqQKiuxVBye2MdTCZ8GtSvQXeayMbC6Weepyrgg7DG", "6nUbGcdHakpNsC79v1WxxBbHFMZi9AbXhHVt5gLGrvGF", "7CV691nhjbtc8BztGLLeX8K2UAjdE13UquQPyAScHnVZ", "8quffCmdTpsaLW7KqFixAtnqtkHxxBrHCHfushU3TWst", "9bZucpaB5cSFHD5DSTsvZftUqqP1KgC8SGQkVDu42BBe", "AnrA8DdaoTFhBh7j52usZuKHAw7KKsXdxGKKiEFp16jN", "D5XHm8T89quTkJoBettPe5qGH2hbQdAj77tScAjG8mg8", "DGb4xJ2FDUJMZkUr8uMsnqCCY9uWXAAF8TPfwtNXGn37", "DdVpf8wFcoSD6nMXPvSpqMTzQK2fXwarrFvJR7i9tg4g", "DkUCtL5y1yCbZVGJ2FTxiUpVyqpBkGsFyouXXjQU7AcJ", "E8wAHHZzx7yVUt93NgZYTbmMwKKRKRJ2jztfXrUpMVyh", "EHBT2yZEHyxnS9KkEg3dg99WXrRkoW7o6p8kwQSJBkjc", "FGETo8T8wMcN2wCjav8VK6eh3dLk63evNDPxzLSJra8B"];
  assert.equal(onEd25519Curve(wallet), true);
  // The associated token account: the first bump, from 255 down, whose hash is off the curve.
  const seeds = [wallet, base58Decode("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")!, base58Decode("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")!];
  const program = base58Decode("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")!;
  let ata: Uint8Array | undefined, onCurveTried = 0;
  for (let bump = 255; bump >= 0 && !ata; bump--) {
    const h = createHash("sha256").update(Buffer.concat([...seeds, Buffer.from([bump]), program, Buffer.from("ProgramDerivedAddress")])).digest();
    if (onEd25519Curve(h)) onCurveTried++;
    else ata = new Uint8Array(h);
  }
  assert.ok(ata);
  assert.ok(accounts.some((a) => hex(base58Decode(a)!) === hex(ata!)), "the derived token account is the wallet's real one");
});
