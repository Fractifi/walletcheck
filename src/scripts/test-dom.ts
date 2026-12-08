// A minimal fake DOM for driving main.ts under node --test. The page never loads this file.
export class El {
  tag: string; id = ""; hidden = false; textContent = ""; disabled = false; className = ""; title = "";
  type = ""; name = ""; checked = false; href = "";
  children: any[] = []; attrs: Record<string, string> = {}; dataset: Record<string, string> = {};
  listeners: Record<string, ((e: any) => void)[]> = {};
  classList = { toggle() {}, add() {}, remove() {} };
  protected v = "";
  get value() { return this.v; }
  set value(s: string) { this.v = s; }
  constructor(tag: string, id = "") { this.tag = tag; this.id = id; }
  addEventListener(t: string, f: (e: any) => void) { (this.listeners[t] ??= []).push(f); }
  fire(t: string, extra: Record<string, unknown> = {}) { for (const f of this.listeners[t] ?? []) f({ target: this, preventDefault() {}, ...extra }); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  replaceChildren(...c: any[]) { this.children = c; }
  append(...c: any[]) { this.children.push(...c); }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel: string) { return this.children.filter((c) => typeof c === "object" && c.tag === sel); }
  focus() { (globalThis as any).focusedId = this.id; }
  scrollIntoView() { (globalThis as any).scrolledId = this.id; }
}
export class FakeInput extends El {
  // Like a real one-line <input>: setting the value drops line breaks.
  override get value() { return this.v; }
  override set value(s: string) { this.v = String(s).replace(/[\r\n]/g, ""); }
}

const IDS = [
  "kc-form", "kc-input", "kc-field", "kc-err", "kc-detect", "kc-label", "kc-note", "kc-alt", "kc-who", "kc-go",
  "kc-manual", "kc-manual-open", "kc-result", "kc-copy", "kc-status", "kc-clear", "kc-res-addr", "kc-flag",
  "kc-title", "kc-body", "kc-do", "kc-do-h", "kc-src", "kc-cta", "kc-next", "kc-share-x", "kc-share-addr",
  "kc-share-addr-panel", "kc-share-addr-x", "kc-share-addr-warn", "kc-link-note", "kc-near-id", "kc-near-wrap", "kc-more", "kc-more-a", "kc-side-note",
];

/** Builds the page's elements and browser globals; call before importing main.ts. */
export function setupDom(hash = "") {
  const byId: Record<string, El> = {};
  for (const id of IDS) byId[id] = id === "kc-input" ? new FakeInput("input", id) : new El("div", id);
  const legend = new El("legend");
  legend.textContent = "default question";
  byId["kc-manual"].children = [legend, ...["yes", "no", "unsure"].map((v) => Object.assign(new FakeInput("input"), { type: "radio", value: v }))];
  byId["kc-form"].dataset.shareUrl = "https://pubkeycheck.greywick.digital";
  const win = new El("window");
  const location = { origin: "https://pubkeycheck.greywick.digital", pathname: "/", search: "", hash };
  const replaced: string[] = [];
  Object.assign(globalThis, {
    HTMLInputElement: FakeInput,
    HTMLElement: El,
    document: { getElementById: (id: string) => byId[id] ?? null, createElement: (t: string) => new El(t) },
    location,
    window: win,
    history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); location.hash = ""; } },
  });
  return { byId, win, location, replaced };
}
