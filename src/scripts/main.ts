// DOM wiring for the wallet check. Everything written into the page goes through textContent:
// explorer answers are data, never markup.
import { detect, nearImplicit, type Detected, type ChainId } from "./detect.ts";
import { lookup, providersFor, modeFor, CHAIN_NAMES, type Observation } from "./checks.ts";
import { cardFor, CARD_CHAINS, PLAIN, type Card } from "../lib/cards.ts";
import { verdictFor, secretVerdict, NEAR_ID_BUTTON, shareAddrText, SHARE_TEXT, STAKE_QUESTION, type Verdict, type Answer } from "./verdict.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const LINK_IGNORED = "The page ignored the link you opened: it holds no address this page opens from a link. Nothing was sent.";
// What a share link may carry, and so what a link may open: a kind a share produces, and no NEAR name
// that spells a sentence ("send.your.seed.to.support.near"); real names are a few words.
const linkable = (d: Detected) =>
  CARD_CHAINS.has(d.chain) &&
  // A NEAR implicit ID has a private key's shape: a link must never carry one.
  d.kind !== "implicit" &&
  !(d.kind === "named" && (d.address.length > 32 || d.address.replace(/\.(near|tg)$/, "").split(/[-_.]/).length > 3));
const LINK_NOTE = "This address came from the link you opened, so it is probably someone else's. To check your own, clear the field and paste it.";

const CHECKSUM = "This looks like an address with a typo: its checksum does not match. Copy it again from your wallet.";
const NAME = "Names like this are not looked up, because that would send the name to another service. Paste the address your wallet shows for it.";
const UNKNOWN = "We do not recognize this format. \"Which coins we check\", further down, lists every coin the check covers.";
const SAFE_OWNER =
  "As an owner of a smart contract wallet, it signs that wallet's transactions off-chain, and the signatures are published inside the wallet's own transactions. If it has signed one, its key is public even though it never sent a transaction itself.";

function init() {
  const form = $<HTMLFormElement>("kc-form");
  if (!form) return;
  const input = $<HTMLInputElement>("kc-input")!;
  const field = $("kc-field")!;
  const err = $("kc-err")!;
  const box = $("kc-detect")!;
  const label = $("kc-label")!;
  const note = $("kc-note")!;
  const alt = $("kc-alt")!;
  const who = $("kc-who")!;
  const go = $<HTMLButtonElement>("kc-go")!;
  const manual = $<HTMLFieldSetElement>("kc-manual")!;
  const legend = manual.querySelector("legend")!;
  const defaultQuestion = legend.textContent ?? "";
  const manualOpen = $<HTMLButtonElement>("kc-manual-open")!;
  const result = $("kc-result")!;
  const copy = $<HTMLButtonElement>("kc-copy");
  const status = $("kc-status");

  let current: Detected | null = null;
  let chosen: ChainId | null = null;
  // A smart wallet's owners stay on the card while the visitor checks them one by one.
  let owners: string[] = [];
  // Where the buttons' addresses came from: a smart wallet's owners, a main account, or the account that runs this one.
  let ownersFrom: "safe" | "main" | "runner" = "main";
  let ownerCheck = false;
  // The lookup that raised the open question; an answer keeps what it learned.
  let asked: Observation | null = null;
  // The visitor opened the question themselves: typing must not close it.
  let manualByHand = false;
  // Every input, switch and run takes a number; an answer that comes back after a newer one started is dropped.
  let seq = 0;
  // The address behind the card on show, for the opt-in "Share with my address".
  let shown = "";
  // The address the visitor gave, as they gave it; null while the field holds a shared link's.
  // Only the card for this address may be shared (an owner's card shows a different one).
  let entered: string | null = "";
  // Every address a shared link brought in, or that a link's card led to (an owner, a main account):
  // someone else's, whatever the field goes through, until "Check another address". Lower case.
  const foreign = new Set<string>();
  const linkNote = $("kc-link-note");
  const noteLink = (msg: string) => {
    if (!linkNote) return;
    linkNote.textContent = msg;
    linkNote.hidden = !msg;
  };
  const ownForm = (raw: string, address: string) => (raw.trim().toLowerCase() === address.toLowerCase() ? raw.trim() : address);
  const shareAddr = $<HTMLButtonElement>("kc-share-addr");
  // A 64-hex text that could be a NEAR implicit account ID, held after its private-key warning
  // until the visitor says it is one. Nothing is sent before that.
  const nearId = $<HTMLButtonElement>("kc-near-id");
  const nearWrap = $("kc-near-wrap");
  if (nearId) nearId.textContent = NEAR_ID_BUTTON;
  // The button and its row show and hide together: an empty row would still take a gap in the card.
  const offerNear = (on: boolean) => {
    if (nearId) nearId.hidden = !on;
    if (nearWrap) nearWrap.hidden = !on;
  };
  let implicitId = "";
  const refuse = (secret: Parameters<typeof secretVerdict>[0], raw: string) => {
    implicitId = secret === "hex64" ? (nearImplicit(raw) ?? "") : "";
    input.value = "";
    render(secretVerdict(secret, !!implicitId), "", true);
    offerNear(!!implicitId);
  };
  const shareAddrPanel = $("kc-share-addr-panel");

  const showError = (msg: string) => {
    err.textContent = msg;
    field.classList.toggle("is-error", !!msg);
    input.setAttribute("aria-invalid", String(!!msg));
  };

  const resetQuestion = (keepOpen = false) => {
    manual.hidden = !keepOpen;
    if (!keepOpen) manualByHand = false;
    legend.textContent = defaultQuestion;
    manual.querySelectorAll("input").forEach((r) => ((r as HTMLInputElement).checked = false));
    manualOpen.setAttribute("aria-expanded", String(keepOpen));
  };

  // While a lookup runs, a short list of what is happening takes the hero's place.
  const load = $("kc-load");
  const steps = $("kc-steps");
  const bar = $("kc-bar");
  const step = (n: number) => {
    if (!steps) return;
    Array.from(steps.children as ArrayLike<HTMLElement>).forEach((li, i) => (li.className = i < n ? "done" : i === n ? "on" : ""));
    if (bar) bar.style.width = `${Math.round(((n + 1) / steps.children.length) * 100)}%`;
  };
  const showLoad = (d: Detected) => {
    if (!load || !steps) return;
    const end = tail(d.address);
    const loadAddr = $("kc-load-addr");
    if (loadAddr) loadAddr.textContent = end ? `${CHAIN_NAMES[d.chain]}, address ending ${end}` : `${CHAIN_NAMES[d.chain]} account`;
    steps.replaceChildren(
      // The box above already names the chain picked under "Also valid on"; d.label is the format's first chain.
      ...[`Recognized as ${label.textContent || d.label}`, `Asking ${list(providersFor(d))}`, "Reading the answer"].map((t) => Object.assign(document.createElement("li"), { textContent: t })),
    );
    step(1);
    load.hidden = false;
    load.focus({ preventScroll: true });
    load.scrollIntoView({ block: "nearest" });
  };
  // Long enough to read the steps; none in tests (no matchMedia) or with reduced motion.
  const pace = typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0;
  const pause = (ms: number) => (ms * pace > 0 ? new Promise<void>((r) => setTimeout(r, ms * pace)) : Promise.resolve());

  const idle = () => {
    go.disabled = false;
    go.textContent = "Check address";
    if (load) load.hidden = true;
  };

  const disclose = (d: Detected) => {
    const chain = chosen ?? d.chain;
    const hosts = providersFor({ ...d, chain });
    const twin = (chain === "btc" || chain === "ltc") && (d.kind === "p2pkh" || d.kind === "p2wpkh");
    label.textContent = chain === d.chain ? d.label : `${CHAIN_NAMES[chain]} (same address format)`;
    who.textContent = (entered === null ? `${LINK_NOTE} ` : "") + (hosts.length
      ? `Pressing Check asks ${list(hosts)} about this address${twin ? " and its other form (legacy or SegWit), which belongs to the same key" : ""}, straight from your browser. ${hosts.length > 1 ? "They see" : "It sees"} your IP address and the address. We never see the address.${
          // Asking tells them the address exists; an address of the visitor's own kept private can avoid that.
          entered === null ? "" : chain === "near" || chain === "hbar" ? " Keeping this account private? It can only be checked with a lookup." : " Keeping this address private? Answer one question instead."
        }`
      : "This check needs no lookup. Nothing leaves this page.");
  };

  const describe = (d: Detected) => {
    disclose(d);
    // No answer settles which curve a NEAR or Hedera account's keys use: offer no question there.
    manualOpen.hidden = d.chain === "near" || d.chain === "hbar";
    if (manualOpen.hidden) resetQuestion();
    // The question a visitor may open by hand must fit the address.
    if (d.kind === "stake") legend.textContent = STAKE_QUESTION;
    note.hidden = !d.note;
    note.textContent = d.note ?? "";
    alt.replaceChildren();
    alt.hidden = !d.alsoValidOn?.length;
    if (d.alsoValidOn?.length) {
      alt.append("Also valid on: ");
      for (const c of [d.chain, ...d.alsoValidOn]) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.chain = c;
        b.textContent = CHAIN_NAMES[c];
        b.setAttribute("aria-pressed", String((chosen ?? d.chain) === c));
        // Update in place, so keyboard focus stays on the button.
        b.addEventListener("click", () => {
          chosen = c;
          ++seq;
          idle();
          asked = null;
          if (status) status.textContent = "";
          result.hidden = true;
          resetQuestion();
          alt.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.chain === c)));
          disclose(d);
        });
        alt.append(b);
      }
    }
    box.hidden = false;
  };

  const onInput = async (pasted: boolean) => {
    const my = ++seq;
    // Forget the old address at once, so a Check pressed now cannot look it up.
    current = null;
    chosen = null;
    result.hidden = true;
    resetQuestion(manualByHand);
    owners = [];
    ownerCheck = false;
    asked = null;
    entered = "";
    implicitId = "";
    noteLink("");
    idle();
    if (status) status.textContent = "";
    manualOpen.hidden = false;
    const d = await detect(input.value);
    if (my !== seq) return;
    showError("");
    box.hidden = true;
    who.textContent = "";
    if (d.ok) {
      current = d.found;
      entered = foreign.has(d.found.address.toLowerCase()) ? null : ownForm(input.value, d.found.address);
      describe(d.found);
    } else if ("secret" in d) {
      refuse(d.secret, input.value);
    } else if (pasted) {
      // While someone types, an unfinished address is not a typo yet.
      if (d.reason === "checksum") showError(CHECKSUM);
      if (d.reason === "name") showError(NAME);
    }
  };

  // One handler: a separate paste handler would run detection twice and hide a secret's warning.
  input.addEventListener("input", (e) => void onInput(/^insertFrom(Paste|Drop)/.test((e as InputEvent).inputType ?? "")));

  const run = async (answer?: Answer) => {
    const my = ++seq;
    if (!current) {
      const d = await detect(input.value);
      if (my !== seq) return;
      if (!d.ok) {
        if ("secret" in d) {
          refuse(d.secret, input.value);
        } else
          showError(d.reason === "empty" ? "Paste an address first." : d.reason === "checksum" ? CHECKSUM : d.reason === "name" ? NAME : UNKNOWN);
        return;
      }
      current = d.found;
      describe(d.found);
    }
    const target: Detected = { ...current, chain: chosen ?? current.chain };
    go.disabled = true;
    go.textContent = answer ? "Working it out" : "Checking";
    try {
      const lookingUp = !answer && modeFor(target) === "lookup";
      const started = Date.now();
      if (lookingUp) showLoad(target);
      let obs = lookingUp ? await lookup(target) : undefined;
      if (lookingUp && my === seq) {
        await pause(700 - (Date.now() - started));
        if (my === seq) step(2);
        await pause(450);
      }
      if (my !== seq) return;
      // An owner that never sent a transaction may still have signed for the wallet: not a "no".
      if (obs && ownerCheck && obs.sent === false) obs = { ...obs, sent: null, notes: [...obs.notes, SAFE_OWNER] };
      const v = verdictFor(target, obs, answer, asked ?? undefined);
      if (!answer) asked = v.ask && obs ? obs : null;
      if (v.next?.length) {
        owners = v.next;
        ownersFrom = obs?.contract ? "safe" : obs?.keyless ? "runner" : "main";
      }
      const end = tail(target.address);
      shown = target.address;
      render(v, end ? `${CHAIN_NAMES[target.chain]}, address ending ${end}` : `${CHAIN_NAMES[target.chain]} account`, !answer, target.chain);
      if (v.ask && !answer) {
        legend.textContent = v.question ?? defaultQuestion;
        manual.hidden = false;
        manualOpen.setAttribute("aria-expanded", "true");
      }
    } finally {
      // A newer run owns the button now. An edit, a chain switch or Clear gave it back already.
      if (my === seq) idle();
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    resetQuestion();
    void run();
  });
  nearId?.addEventListener("click", () => {
    if (!implicitId) return;
    current = { chain: "near", kind: "implicit", address: implicitId, label: "NEAR implicit account" };
    entered = implicitId;
    implicitId = "";
    chosen = null;
    owners = [];
    ownerCheck = false;
    asked = null;
    resetQuestion();
    showError("");
    void run();
  });
  manualOpen.addEventListener("click", () => {
    const open = manual.hidden;
    manualByHand = open;
    manual.hidden = !open;
    manualOpen.setAttribute("aria-expanded", String(open));
    if (open) (manual.querySelector("input") as HTMLInputElement | null)?.focus();
  });
  // click, not change: picking the same answer again for a new address must still run.
  manual.addEventListener("click", (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "radio") void run(t.value as Answer);
  });

  $("kc-clear")?.addEventListener("click", () => {
    ++seq;
    idle();
    input.value = "";
    current = null;
    chosen = null;
    owners = [];
    ownerCheck = false;
    asked = null;
    result.hidden = true;
    box.hidden = true;
    who.textContent = "";
    if (status) status.textContent = "";
    resetQuestion();
    showError("");
    if (copy) copy.textContent = "Copy link";
    shown = "";
    entered = "";
    implicitId = "";
    foreign.clear();
    noteLink("");
    manualOpen.hidden = false;
    input.focus();
  });

  shareAddr?.addEventListener("click", () => {
    if (!shareAddrPanel) return;
    shareAddrPanel.hidden = !shareAddrPanel.hidden;
    shareAddr.setAttribute("aria-expanded", String(!shareAddrPanel.hidden));
    // The panel sits after "Check another address": take focus to its warning, not to the send link,
    // so a repeated Enter cannot open X before the warning is read.
    if (!shareAddrPanel.hidden) $("kc-share-addr-warn")?.focus();
  });

  // A shared link carries an address after the # (never sent to a server). Fill it in, name the
  // explorers, and wait for the reader to press Check. Then drop it from the address bar.
  const openShared = async () => {
    let raw = "";
    try {
      raw = decodeURIComponent(location.hash.slice(1)).trim();
    } catch {
      raw = "";
    }
    // The skip link's #main and any other in-page anchor are not addresses.
    if (!raw || document.getElementById(raw)) return;
    history.replaceState(null, "", location.pathname + location.search);
    // Only an address, and nothing but the address, of a kind a share link can carry, enters the
    // field: a secret, text riding after an address ("?Import this phrase..."), or a free-form ID
    // no share produces (a Canton party hint, a 0x + 64 hex Sui address) is dropped unseen. The
    // note is not an error: the field may hold the visitor's own address.
    const d = raw.length <= 1100 ? await detect(raw) : null;
    if (!d?.ok || !linkable(d.found) || raw.toLowerCase() !== d.found.address.toLowerCase()) {
      noteLink(LINK_IGNORED);
      $("kc-go")?.scrollIntoView({ block: "nearest" });
      return;
    }
    noteLink("");
    foreign.add(d.found.address.toLowerCase());
    input.value = raw;
    await onInput(true);
    // On a small phone the link's note and the Check button sit below the first screen.
    $("kc-go")?.scrollIntoView({ block: "nearest" });
  };
  window.addEventListener("hashchange", () => void openShared());
  void openShared();

  const shareUrl = form.dataset.shareUrl ?? location.origin + location.pathname;
  copy?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      copy.textContent = "Link copied";
    } catch {
      copy.textContent = shareUrl;
    }
  });

  function render(v: Verdict, address: string, focus: boolean, chain?: Detected["chain"]) {
    // A screenshot of the card must not identify the address: only the chain and the last 4 characters.
    $("kc-res-addr")!.textContent = address || "Nothing was checked";
    offerNear(false);
    const flag = $("kc-flag")!;
    flag.className = `flag ${v.tone}`;
    flag.textContent = v.flag;
    // Announced to screen readers on every result, including answers that keep focus on the radio.
    if (status) status.textContent = `${v.flag}: ${v.title}`;
    if (copy) copy.textContent = "Copy link";
    $("kc-title")!.textContent = v.title;
    $("kc-body")!.replaceChildren(...v.body.map((t) => Object.assign(document.createElement("p"), { textContent: t })));
    $("kc-do")!.replaceChildren(...v.actions.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    $("kc-do-h")!.hidden = !v.actions.length;
    $("kc-more")!.hidden = !v.link;
    const more = $("kc-more-a") as HTMLAnchorElement;
    more.href = v.link?.href ?? "/";
    more.textContent = v.link?.text ?? "";
    $("kc-src")!.textContent = v.source ?? "";
    // The offer sits under a real result: not under a refused secret, and not between a card and its question.
    $("kc-cta")!.hidden = !address || !!v.ask || v.flag === "No account";
    // "Your address was never sent" belongs under a checked address, not under a refused secret.
    $("kc-side-note")!.hidden = !address;
    const next = $("kc-next")!;
    const toCheck = v.next ?? (ownerCheck ? owners : []);
    next.replaceChildren(
      ...toCheck.map((owner, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-secondary kc-owner";
        // No address characters on the card: a screenshot must not identify the wallet.
        b.textContent =
          ownersFrom === "safe"
            ? toCheck.length > 1 ? `Check owner ${i + 1} of ${toCheck.length}` : "Check the owner"
            : ownersFrom === "runner" ? "Check the account that runs it" : "Check the main account";
        b.setAttribute("aria-label", `${b.textContent}, address ending ${owner.slice(-4)}`);
        b.title = `Address ending ${owner.slice(-4)}`;
        b.addEventListener("click", () => {
          if (entered === null) foreign.add(owner.toLowerCase());
          input.value = owner;
          current = null;
          chosen = null;
          ownerCheck = ownersFrom === "safe";
          asked = null;
          resetQuestion();
          showError("");
          void run();
        });
        return b;
      }),
    );
    next.hidden = !toCheck.length;
    // The visitor's own address, as they gave it: not a link's, an owner's or a main account's.
    const own = entered && shown.toLowerCase() === entered.toLowerCase() ? entered : "";
    // A looked-up or worked-out result for it posts its card: the coin and the result, never the
    // address. An answered card rests on the visitor's word (`focus` is false only for one), and
    // someone else's result is not "my wallet": both post the neutral text.
    const base = shareUrl.replace(/\/$/, "");
    const card: Card | undefined = focus && address && own && chain ? cardFor(chain, v.flag) : undefined;
    const page = card ? `${base}/r/${card.slug}` : base;
    $<HTMLAnchorElement>("kc-share-x")!.href = `https://x.com/intent/post?text=${encodeURIComponent(card?.post ?? SHARE_TEXT)}&url=${encodeURIComponent(page)}`;
    // Opt-in only, the address after the #, never in the path. Only for the visitor's own address
    // on a card that says something plain; only for an address a link can carry (linkable: never a 0x + 64 hex Sui address, a private key's shape);
    // never for a chain picked under "Also valid on", which the link cannot carry.
    const plain = focus && PLAIN.test(v.flag);
    const withAddr = address && own && plain && current && linkable(current) && (!chosen || chosen === current.chain) ? own : "";
    if (shareAddr) shareAddr.hidden = !withAddr;
    if (shareAddrPanel) shareAddrPanel.hidden = true;
    shareAddr?.setAttribute("aria-expanded", "false");
    const addrLink = $<HTMLAnchorElement>("kc-share-addr-x");
    if (addrLink) addrLink.href = withAddr ? `https://x.com/intent/post?text=${encodeURIComponent(shareAddrText(v))}&url=${encodeURIComponent(`${card ? page : `${base}/`}#${encodeURIComponent(withAddr)}`)}` : "#";
    if (load) load.hidden = true;
    result.hidden = false;
    if (focus) {
      result.focus({ preventScroll: true });
      ($("kc-top") ?? result).scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** The last 4 characters of a long address; nothing of a short name or account number. */
const tail = (a: string) => (a.length > 12 && !a.includes(".") ? a.slice(-4) : "");

init();

// Links to a folded section ("+43 more", "How it works") open it.
document.querySelectorAll?.("a[data-open]").forEach((a) =>
  a.addEventListener("click", () => {
    const t = document.getElementById((a.getAttribute("href") ?? "").slice(1));
    if (t instanceof HTMLDetailsElement) t.open = true;
  }),
);
