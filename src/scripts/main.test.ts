// node --test src/scripts/*.test.ts
// The page wiring, driven through a minimal fake DOM: the cases where a visitor could be left
// with a stuck button, a vanished secret warning, or the offer between a card and its question.
import { test } from "node:test";
import assert from "node:assert/strict";

class El {
  tag: string; id = ""; hidden = false; textContent = ""; value = ""; disabled = false; className = ""; title = "";
  type = ""; name = ""; checked = false;
  children: any[] = []; attrs: Record<string, string> = {}; dataset: Record<string, string> = {};
  listeners: Record<string, ((e: any) => void)[]> = {};
  classList = { toggle() {}, add() {}, remove() {} };
  constructor(tag: string, id = "") { this.tag = tag; this.id = id; }
  addEventListener(t: string, f: (e: any) => void) { (this.listeners[t] ??= []).push(f); }
  fire(t: string, extra: Record<string, unknown> = {}) { for (const f of this.listeners[t] ?? []) f({ target: this, preventDefault() {}, ...extra }); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  replaceChildren(...c: any[]) { this.children = c; }
  append(...c: any[]) { this.children.push(...c); }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel: string) { return this.children.filter((c) => typeof c === "object" && (c.tag === sel || (sel === "button" && c.tag === "button"))); }
  focus() {}
  scrollIntoView() {}
}
class FakeInput extends El {}
Object.assign(globalThis, { HTMLInputElement: FakeInput, HTMLElement: El });

const ids = ["kc-form", "kc-input", "kc-field", "kc-err", "kc-detect", "kc-label", "kc-note", "kc-alt", "kc-who", "kc-go", "kc-manual", "kc-manual-open", "kc-result", "kc-copy", "kc-status", "kc-clear", "kc-res-addr", "kc-flag", "kc-title", "kc-body", "kc-do", "kc-do-h", "kc-src", "kc-cta", "kc-next", "kc-share-x"];
const byId: Record<string, El> = {};
for (const id of ids) byId[id] = id === "kc-input" ? new FakeInput("input", id) : new El("div", id);
const legend = new El("legend");
legend.textContent = "default question";
byId["kc-manual"].children = [legend, ...["yes", "no", "unsure"].map((v) => Object.assign(new FakeInput("input"), { type: "radio", value: v }))];
byId["kc-form"].dataset.shareUrl = "https://walletcheck.greywick.digital";
Object.assign(globalThis, {
  document: { getElementById: (id: string) => byId[id] ?? null, createElement: (t: string) => new El(t) },
  location: { origin: "https://walletcheck.greywick.digital", pathname: "/" },
});

// Every explorer answers "never used"; a test may hold the answers back to keep a run in flight.
let hold: Promise<void> = Promise.resolve();
const zero = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 };
globalThis.fetch = (async (url: string | URL) => {
  await hold;
  const u = new URL(String(url));
  const body = u.host === "mempool.space" ? { chain_stats: zero, mempool_stats: zero } : { received: 0, confirmed: 0, unconfirmed: 0, txs: 0 };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;

await import("./main.ts");
const tick = () => new Promise((r) => setTimeout(r, 30));
const input = byId["kc-input"], go = byId["kc-go"];
// As a browser does it: the paste event first, then the new value and its input event.
const paste = async (s: string) => {
  input.fire("paste");
  input.value = s;
  input.fire("input", { inputType: "insertFromPaste" });
  await tick();
};

test("switching chain while a lookup runs gives the Check button back", async () => {
  let release!: () => void;
  hold = new Promise((r) => (release = r));
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  byId["kc-form"].fire("submit");
  await tick();
  assert.equal(go.disabled, true);
  const bch = byId["kc-alt"].children.find((c: any) => typeof c === "object" && c.dataset.chain === "bch");
  bch.fire("click");
  release();
  await tick();
  await tick();
  assert.equal(go.disabled, false);
  assert.equal(go.textContent, "Check address");
});

test("a real result shows the offer", async () => {
  hold = Promise.resolve();
  await paste("1BpEi6DfDAUFd7GtittLSdBeYJvcoaVggu");
  byId["kc-form"].fire("submit");
  await tick();
  await tick();
  assert.equal(byId["kc-result"].hidden, false);
  assert.equal(byId["kc-cta"].hidden, false);
});

test("a pasted secret keeps its warning, clears the field and shows no offer", async () => {
  await paste("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  assert.equal(input.value, "");
  assert.equal(byId["kc-result"].hidden, false);
  assert.match(byId["kc-title"].textContent, /recovery phrase/);
  assert.equal(byId["kc-cta"].hidden, true);
});

test("a card that asks the question has no offer between it and the question", async () => {
  await paste("0x" + "ab".repeat(32));
  byId["kc-form"].fire("submit");
  await tick();
  assert.equal(byId["kc-manual"].hidden, false);
  assert.equal(byId["kc-cta"].hidden, true);
});
