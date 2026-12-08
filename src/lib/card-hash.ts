// Build and test time only (node:crypto, node:fs; run from the repository root, since the build bundles
// this file where import.meta.url does not point at the source): the hash of what a card
// image is rendered from, its text and scripts/card.html. scripts/cards.mjs records it per image, with
// the image's own hash, in public/assets/cards/manifest.json. cards.test.ts fails when either no longer
// matches, and the preview image URL carries it, so a re-render busts the platforms' caches.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cardText, type Card } from "./cards.ts";

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const template = () => sha(readFileSync(join(process.cwd(), "scripts/card.html")));

export const cardHash = (c: Card) => sha(template() + JSON.stringify(cardText(c))).slice(0, 16);
export const fileHash = (path: string) => sha(readFileSync(path)).slice(0, 16);
