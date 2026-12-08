# Wallet check

[pubkeycheck.greywick.digital](https://pubkeycheck.greywick.digital): paste a public crypto address and see whether the public key behind it is already on-chain, and what to do about it. Built by Greywick Digital after Justin Drake's posts of 3 and 6 December 2026 on an improved classical attack on elliptic curve discrete log.

## How it keeps its promise

The page says it never sees or stores your address. That holds because:

- **There is no server code.** The site is static files. The visitor's browser asks public block explorers directly, one or two per check (`src/scripts/checks.ts`, every host listed there), and the page names them before the visitor presses Check.
- **The browser enforces it.** `vercel.json` sends a Content-Security-Policy that allows connections only to those explorers and scripts only from this site. `src/scripts/csp.test.ts` fails if `checks.ts` and the CSP drift apart.
- **No ad trackers, no third-party scripts, no inline scripts.** Visits are counted by Vercel Web Analytics, served from this site, with no cookies. `src/scripts/analytics.ts` cuts each view's URL down to the site and the page's path, so the address after the # in a shared link never reaches it. `scripts/check.mjs` fails the build on any other tracker string, a third-party script, an inline script, or Vercel's stock Astro component, which sends the whole URL.
- **The address never reaches our servers.** The form has no action; requests go out with no cookies and no referrer. Share on X posts the coin and the result (a card from `src/lib/cards.ts`), never the address. Only the opt-in Share with my address puts it in a link, after the `#`, which browsers do not send to the site the link points to (opening X does send it to X). Opening such a link drops the address from the address bar, fills the field, says it came from a link, and waits for Check. A secret in a link never reaches the field.
- **Secrets are refused.** Recovery phrases, private keys and extended keys are recognized and never sent anywhere (`src/scripts/detect.ts`). Bare 64-hex text may be a private key or a NEAR implicit account ID: it is refused like a key, and goes to a NEAR RPC (rpc.mainnet.fastnear.com) only if it could be an account ID and the visitor then presses the button that says it is one.

## Layout

| Path | Is |
|---|---|
| `src/pages/index.astro` | The page and its copy. Quotes and figures carry their source links |
| `src/scripts/detect.ts` | What a pasted string is, with checksums: base58check, bech32/bech32m, CashAddr, EIP-55, StrKey, TON |
| `src/scripts/checks.ts` | Which explorer each chain asks, and how each answer is read |
| `src/scripts/verdict.ts` | The words the visitor reads for each outcome |
| `src/scripts/main.ts` | DOM wiring. Everything goes in through `textContent` |
| `src/lib/coins.ts` | The 50-coin coverage table (CoinMarketCap, read on the date in `RANKED_ON`) |
| `public/assets/greywick.css`, `greywick.js`, `fonts/` | The Greywick Digital design kit, copied from `Fractifi/greywick-site` |
| `public/assets/coins/` | The coin logos under the address field, white, copied unchanged from `svg/white` of github.com/spothq/cryptocurrency-icons (CC0, `LICENSE.md` there) |
| `scripts/og.html` | Source of the share card `public/assets/og.png` |
| `src/lib/cards.ts` | Result cards: one share page (`/r/<chain>-<result>`) and preview image per coin and result, never an address |
| `scripts/card.html`, `scripts/cards.mjs` | Source and renderer of `public/assets/cards/*.png` (`node scripts/cards.mjs`, headless Chrome) |

## Working on it

```bash
npm ci
npm run dev        # http://localhost:4321
npm run check      # build, post-build checks, unit tests
```

Every push to `main` deploys to production on Vercel (team `fractifi`, project `walletcheck`); every pull request gets a preview.

## License

The code is public so that anyone can check what the page does with an address. Copyright 2026 Greywick Digital, all rights reserved. The Host Grotesk font in `public/assets/fonts/` is under the SIL Open Font License 1.1 (`public/assets/fonts/OFL.txt`). The coin logos in `public/assets/coins/` are from cryptocurrency-icons, under CC0 1.0 (`public/assets/coins/LICENSE.md`); CC0 covers the icon files, not the marks, and each logo is its owner's trademark.
