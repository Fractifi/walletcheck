// Build and test time only (node:crypto): the hash of the text a card image shows. scripts/cards.mjs
// records it per image in public/assets/cards/manifest.json; cards.test.ts fails when a card's text
// changed without a new render, and the preview image URL carries it, so a re-render busts caches.
import { createHash } from "node:crypto";
import { cardText, type Card } from "./cards.ts";

export const cardHash = (c: Card) => createHash("sha256").update(JSON.stringify(cardText(c))).digest("hex").slice(0, 16);
