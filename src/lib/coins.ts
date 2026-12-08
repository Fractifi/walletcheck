// The coverage table on the wallet check page: the 50 largest coins on CoinMarketCap, read on
// 7 December 2026 (ranks 16-50 from the page's table order). Re-read the ranking at
// https://coinmarketcap.com/ when updating, and change RANKED_ON with it.
// "What the check does" must match src/scripts/checks.ts.
import { EVM_CHAINS } from "../scripts/checks.ts";

export const RANKED_ON = "7 December 2026";

const EVM = `Paste the 0x address that holds it: checked on ${EVM_CHAINS.length} EVM chains`;
const EVM_TOKEN = (chains: string) => `A token on ${chains}. ${EVM}`;

// `link` adds a link after the check text, to another page of this site.
export const COINS: { rank: number; name: string; ticker: string; curve: string; check: string; link?: { text: string; href: string } }[] = [
  { rank: 1, name: "Bitcoin", ticker: "BTC", curve: "secp256k1", check: "Looked up: has the address, or the same key on Bitcoin Cash, ever spent. Taproot (bc1p) shows its key by design" },
  { rank: 2, name: "Ethereum", ticker: "ETH", curve: "secp256k1", check: `Looked up: has the address sent a transaction, on ${EVM_CHAINS.length} EVM chains` },
  { rank: 3, name: "Tether", ticker: "USDT", curve: "secp256k1", check: "A token on Ethereum, TRON and others. Paste the 0x or T address that holds it" },
  { rank: 4, name: "USDC", ticker: "USDC", curve: "secp256k1, Ed25519", check: "A token on Ethereum, Solana and others. Paste the address that holds it" },
  { rank: 5, name: "BNB", ticker: "BNB", curve: "secp256k1", check: "Looked up on BNB Smart Chain with the other EVM chains" },
  { rank: 6, name: "XRP", ticker: "XRP", curve: "secp256k1 or Ed25519", check: "Looked up: has the account sent a transaction" },
  { rank: 7, name: "Solana", ticker: "SOL", curve: "Ed25519", check: "No lookup: a wallet address is its public key. A program-derived address (a multisig vault, most token accounts) has no key, and the page says so" },
  { rank: 8, name: "TRON", ticker: "TRX", curve: "secp256k1", check: "Looked up: has the account sent a transaction" },
  { rank: 9, name: "Hyperliquid", ticker: "HYPE", curve: "secp256k1", check: "Looked up on HyperEVM with the other EVM chains, and on Hyperliquid's exchange, which signs with the same key" },
  { rank: 10, name: "Zcash", ticker: "ZEC", curve: "secp256k1; shielded pools differ", check: "Transparent (t1, t3): looked up. Shielded (zs, u1): explained, nothing to look up" },
  { rank: 11, name: "UNUS SED LEO", ticker: "LEO", curve: "secp256k1", check: EVM_TOKEN("Ethereum (also EOS)") },
  { rank: 12, name: "Dogecoin", ticker: "DOGE", curve: "secp256k1", check: "Looked up: has the address ever spent" },
  { rank: 13, name: "Monero", ticker: "XMR", curve: "Ed25519", check: "No lookup: every Monero output carries a public key" },
  { rank: 14, name: "Chainlink", ticker: "LINK", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 15, name: "Cardano", ticker: "ADA", curve: "Ed25519", check: "One question: explorers do not yet answer browser lookups" },
  { rank: 16, name: "Ethena USDe", ticker: "USDe", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 17, name: "Stellar", ticker: "XLM", curve: "Ed25519", check: "No lookup: the address is the public key" },
  { rank: 18, name: "Dai", ticker: "DAI", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 19, name: "Bitcoin Cash", ticker: "BCH", curve: "secp256k1", check: "Looked up: has the address, or the same key on Bitcoin, ever spent" },
  { rank: 20, name: "NEAR Protocol", ticker: "NEAR", curve: "Ed25519, secp256k1 or ML-DSA-65 (post-quantum)", check: "Looked up for named (.near, .tg, .sweat, .aurora, .kaiching), 0s and 0u accounts: which kinds of key can move the funds. A 64-hex implicit ID looks like a private key, so it is sent only when it could be an ID and you press the button that says it is one. A near.com account is checked by its wallet's own address" },
  { rank: 21, name: "Tether Gold", ticker: "XAUt", curve: "secp256k1", check: EVM_TOKEN("Ethereum (also TRON)") },
  { rank: 22, name: "Canton", ticker: "CC", curve: "Ed25519 or P-256 (secp256k1, P-384 and ML-DSA-65 possible)", check: "Explained: party keys are visible to synchronizer members, not the public.", link: { text: "See our post-quantum PoC", href: "/canton-pq" } },
  { rank: 23, name: "Ripple USD", ticker: "RLUSD", curve: "secp256k1", check: "A token on the XRP Ledger and Ethereum. Paste the r or 0x address that holds it" },
  { rank: 24, name: "Litecoin", ticker: "LTC", curve: "secp256k1", check: "Looked up: has the address ever spent. ltc1p and MWEB show their keys by design" },
  { rank: 25, name: "Avalanche", ticker: "AVAX", curve: "secp256k1", check: "C-Chain (0x): looked up with the EVM chains. X/P-Chain (avax1): looked up" },
  { rank: 26, name: "Global Dollar", ticker: "USDG", curve: "secp256k1, Ed25519", check: "A token on Ethereum, Solana and others. Paste the address that holds it" },
  { rank: 27, name: "Uniswap", ticker: "UNI", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 28, name: "Sui", ticker: "SUI", curve: "Ed25519 (mostly)", check: "One question: a Sui address looks like a private key, so it is never sent" },
  { rank: 29, name: "PayPal USD", ticker: "PYUSD", curve: "secp256k1, Ed25519", check: "A token on Ethereum, Solana and others. Paste the address that holds it" },
  { rank: 30, name: "Gram (formerly Toncoin)", ticker: "GRAM", curve: "Ed25519", check: "Looked up: is the wallet contract deployed" },
  { rank: 31, name: "Hedera", ticker: "HBAR", curve: "Ed25519 or secp256k1", check: "Looked up: which key type the account publishes" },
  { rank: 32, name: "World Liberty Financial USD", ticker: "USD1", curve: "secp256k1", check: "A token on BNB Smart Chain, Ethereum, Solana and others. Paste the address that holds it" },
  { rank: 33, name: "Shiba Inu", ticker: "SHIB", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 34, name: "Cronos", ticker: "CRO", curve: "secp256k1", check: "Cronos EVM (0x): looked up with the EVM chains. POS chain (cro1): looked up" },
  { rank: 35, name: "Bittensor", ticker: "TAO", curve: "sr25519 or Ed25519 (ML-DSA-65 or Falcon possible)", check: "No lookup: a classical fixed-key address is its public key. A post-quantum or rotating wallet's is not, and the page does not tell them apart" },
  { rank: 36, name: "PAX Gold", ticker: "PAXG", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 37, name: "United Stables", ticker: "U", curve: "secp256k1", check: "A token on BNB Smart Chain, Ethereum, TRON and others. Paste the 0x or T address that holds it" },
  { rank: 38, name: "OKB", ticker: "OKB", curve: "secp256k1", check: EVM_TOKEN("Ethereum and X Layer") + " (X Layer itself is not checked)" },
  { rank: 39, name: "Pepe", ticker: "PEPE", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 40, name: "MemeCore", ticker: "M", curve: "secp256k1", check: "Its own EVM chain, not looked up. A key that sent on any checked chain is exposed here too" },
  { rank: 41, name: "Quant", ticker: "QNT", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 42, name: "USDD", ticker: "USDD", curve: "secp256k1", check: "A token on TRON, Ethereum and others. Paste the T or 0x address that holds it" },
  { rank: 43, name: "Aave", ticker: "AAVE", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 44, name: "Venice Token", ticker: "VVV", curve: "secp256k1", check: EVM_TOKEN("Base") },
  { rank: 45, name: "Ethena", ticker: "ENA", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 46, name: "Pieverse", ticker: "PIEVERSE", curve: "secp256k1", check: EVM_TOKEN("BNB Smart Chain") },
  { rank: 47, name: "JUST", ticker: "JST", curve: "secp256k1", check: "A token on TRON. Paste the T address that holds it" },
  { rank: 48, name: "Ondo", ticker: "ONDO", curve: "secp256k1", check: EVM_TOKEN("Ethereum") },
  { rank: 49, name: "Aster", ticker: "ASTER", curve: "secp256k1", check: EVM_TOKEN("BNB Smart Chain") },
  { rank: 50, name: "Pump.fun", ticker: "PUMP", curve: "Ed25519", check: "A token on Solana. No lookup: a wallet address is its public key" },
];
