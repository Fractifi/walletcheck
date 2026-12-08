// The page promises that the browser can reach only the explorers it names. vercel.json's
// Content-Security-Policy enforces that, so every host checks.ts calls has to be allowed
// there, and the CSP may allow nothing the checks do not use. Fails when the two drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const checks = readFileSync(new URL("src/scripts/checks.ts", root), "utf8");
const vercel = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));

const hostsInChecks = new Set(
  [...checks.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g), ...checks.matchAll(/host: "([a-z0-9.-]+)"/g)].map((m) => m[1]),
);
const rule = vercel.headers.find((r: { source: string }) => r.source === "/(.*)");
const csp: string = rule?.headers.find((h: { key: string }) => h.key === "Content-Security-Policy")?.value ?? "";
const connect = (/connect-src ([^;]+)/.exec(csp)?.[1] ?? "").trim().split(/\s+/);
const allows = (src: string[], host: string) =>
  src.some((s) => s === `https://${host}` || (s.startsWith("https://*.") && host.endsWith(s.slice("https://*".length))));

test("every page carries a strict CSP", () => {
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /form-action 'none'/);
});

test("every host the checks call is allowed, and nothing else is", () => {
  assert.ok(hostsInChecks.size > 10, `found only ${hostsInChecks.size} hosts in checks.ts`);
  for (const h of hostsInChecks) assert.ok(allows(connect, h), `checks.ts calls ${h} but the CSP blocks it`);
  // 'self' is used by Vercel Web Analytics (/_vercel/insights/), not by checks.ts
  for (const s of connect)
    assert.ok(s === "'self'" || [...hostsInChecks].some((h) => allows([s], h)), `the CSP allows ${s} but no check uses it`);
});

test("no referrer leaves the page, and no opener page can reach it to rewrite its hash", () => {
  const header = (k: string) => rule?.headers.find((h: { key: string }) => h.key === k)?.value;
  assert.equal(header("Referrer-Policy"), "no-referrer");
  assert.equal(header("Cross-Origin-Opener-Policy"), "same-origin");
});
