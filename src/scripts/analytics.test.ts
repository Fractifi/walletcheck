// node --test src/scripts/*.test.ts
// Vercel Web Analytics must never carry an address. Its script sends the page's whole URL, and a
// "Share with my address" link holds the address after the #, so scrub cuts every view down to
// the site and the page's path, and startAnalytics registers scrub before it queues the view.
import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
const added: { src?: string }[] = [];
g.window = g;
g.location = { pathname: "/" };
// Like a browser's, the stub's referrer is a getter on its prototype, which startAnalytics has to shadow.
let referrer = "https://t.co/AbC123?x=1";
g.document = Object.create({ get referrer() { return referrer; } }, {});
Object.assign(g.document, {
  head: { querySelector: () => null, appendChild: (s: { src?: string }) => added.push(s) },
  createElement: () => ({ dataset: {} }),
});
const { scrub, startAnalytics } = await import("./analytics.ts");

const SITE = "https://pubkeycheck.greywick.digital";
const ADDR = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

test("a view keeps only the site and the page's path", () => {
  for (const [url, want] of [
    [`${SITE}/#${ADDR}`, `${SITE}/`],
    [`${SITE}/?a=${ADDR}`, `${SITE}/`],
    [`${SITE}/?a=1#${ADDR}`, `${SITE}/`],
    [`${SITE}/r/btc-exposed#${ADDR}`, `${SITE}/r/btc-exposed`],
    [`${SITE}/`, `${SITE}/`],
  ]) {
    const out = scrub({ type: "pageview", url });
    assert.equal(out?.url, want, url);
    assert.ok(!out!.url.includes(ADDR), url);
  }
});

test("the rest of the event goes through unchanged", () => {
  const ev = { type: "event" as const, url: `${SITE}/#${ADDR}`, payload: { name: "x" } };
  assert.deepEqual(scrub(ev), { ...ev, url: `${SITE}/` });
});

test("a URL that will not parse is not sent", () => {
  assert.equal(scrub({ type: "pageview", url: `/#${ADDR}` }), null);
});

test("the counter registers scrub before it queues the view, and loads Vercel's script from this site", () => {
  startAnalytics();
  const q: [string, unknown][] = g.vaq;
  assert.deepEqual(q[0], ["beforeSend", scrub]);
  const view = q.findIndex(([k]) => k === "pageview");
  assert.ok(view > 0, "no view queued after beforeSend");
  assert.deepEqual(q[view][1], { route: "/", path: "/" });
  assert.equal(added.length, 1);
  assert.match(added[0].src ?? "", /^\/_vercel\/insights\/script\.js$/);
  // The referrer Vercel's script reads is cut to the site it came from.
  assert.equal(g.document.referrer, "https://t.co/");
});

test("an app's referrer, with no web origin, is sent as none", () => {
  referrer = "android-app://com.twitter.android/";
  delete g.document.referrer;
  startAnalytics();
  assert.equal(g.document.referrer, "");
});
