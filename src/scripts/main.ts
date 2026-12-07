// DOM wiring for /walletcheck. Everything written into the page goes through textContent:
// explorer answers are data, never markup.
import { detect, type Detected, type ChainId } from "./detect.ts";
import { lookup, providersFor, modeFor, CHAIN_NAMES } from "./checks.ts";
import { verdictFor, secretVerdict, SHARE_TEXT, type Verdict, type Answer } from "./verdict.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;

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
  const manualOpen = $<HTMLButtonElement>("kc-manual-open")!;
  const result = $("kc-result")!;

  let current: Detected | null = null;
  let chosen: ChainId | null = null;
  let seq = 0;

  const showError = (msg: string) => {
    err.textContent = msg;
    field.classList.toggle("is-error", !!msg);
  };

  const describe = (d: Detected) => {
    const chain = chosen ?? d.chain;
    const hosts = providersFor({ ...d, chain });
    label.textContent = chain === d.chain ? d.label : `${CHAIN_NAMES[chain]} (same address format)`;
    note.hidden = !d.note;
    note.textContent = d.note ?? "";
    who.textContent = hosts.length
      ? `Pressing Check asks ${list(hosts)} about this address, straight from your browser. ${hosts.length > 1 ? "They see" : "It sees"} your IP address and this address. We see neither.`
      : "This check needs no lookup. Nothing leaves this page.";
    alt.replaceChildren();
    alt.hidden = !d.alsoValidOn?.length;
    if (d.alsoValidOn?.length) {
      alt.append("Also valid on: ");
      for (const c of [d.chain, ...d.alsoValidOn]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = CHAIN_NAMES[c];
        b.setAttribute("aria-pressed", String((chosen ?? d.chain) === c));
        b.addEventListener("click", () => {
          chosen = c;
          describe(d);
        });
        alt.append(b);
      }
    }
    box.hidden = false;
  };

  const onInput = async () => {
    const my = ++seq;
    result.hidden = true;
    const d = await detect(input.value);
    if (my !== seq) return;
    current = null;
    chosen = null;
    showError("");
    box.hidden = true;
    if (d.ok) {
      current = d.found;
      describe(d.found);
    } else if ("secret" in d) {
      input.value = "";
      render(secretVerdict(d.secret), "");
    } else if (d.reason === "checksum" && input.value.trim().length > 20) {
      showError("This looks like an address with a typo: its checksum does not match. Copy it again from your wallet.");
    }
  };

  input.addEventListener("input", onInput);
  input.addEventListener("paste", () => setTimeout(onInput, 0));

  const run = async (answer?: Answer) => {
    if (!current) {
      const d = await detect(input.value);
      if (!d.ok) {
        if ("secret" in d) {
          input.value = "";
          render(secretVerdict(d.secret), "");
        } else
          showError(
            d.reason === "empty" ? "Paste an address first." :
            d.reason === "checksum" ? "This looks like an address with a typo: its checksum does not match. Copy it again from your wallet." :
            "We do not recognize this format. The table below lists every coin the check covers.",
          );
        return;
      }
      current = d.found;
      describe(d.found);
    }
    const target: Detected = { ...current, chain: chosen ?? current.chain };
    go.disabled = true;
    go.textContent = answer ? "Working it out" : "Checking";
    try {
      const obs = answer || modeFor(target) !== "lookup" ? undefined : await lookup(target);
      const v = verdictFor(target, obs, answer);
      render(v, `${CHAIN_NAMES[target.chain]} address ending ${tail(target.address)}`);
      if (v.ask && !answer) manual.hidden = false;
    } finally {
      go.disabled = false;
      go.textContent = "Check address";
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    manual.hidden = true;
    void run();
  });
  manualOpen.addEventListener("click", () => {
    manual.hidden = !manual.hidden;
    if (!manual.hidden) (manual.querySelector("input") as HTMLInputElement | null)?.focus();
  });
  manual.addEventListener("change", (e) => {
    const v = (e.target as HTMLInputElement).value as Answer;
    void run(v);
  });

  $("kc-clear")?.addEventListener("click", () => {
    input.value = "";
    current = null;
    result.hidden = true;
    box.hidden = true;
    manual.hidden = true;
    manual.querySelectorAll("input").forEach((r) => ((r as HTMLInputElement).checked = false));
    input.focus();
  });

  const shareUrl = form.dataset.shareUrl ?? location.origin + location.pathname;
  $("kc-copy")?.addEventListener("click", async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(shareUrl);
      b.textContent = "Link copied";
    } catch {
      b.textContent = shareUrl;
    }
  });

  function render(v: Verdict, address: string) {
    // A screenshot of the card must not identify the address: only the chain and the last 4 characters.
    $("kc-res-addr")!.textContent = address || "Nothing was checked";
    const flag = $("kc-flag")!;
    flag.className = `flag ${v.tone}`;
    flag.textContent = v.flag;
    $("kc-title")!.textContent = v.title;
    const body = $("kc-body")!;
    body.replaceChildren(...v.body.map((t) => Object.assign(document.createElement("p"), { textContent: t })));
    const todo = $("kc-do")!;
    todo.replaceChildren(...v.actions.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    $("kc-do-h")!.hidden = !v.actions.length;
    $("kc-src")!.textContent = v.source ?? "";
    const next = $("kc-next")!;
    next.replaceChildren(
      ...(v.next ?? []).map((owner) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-secondary kc-owner mono";
        b.textContent = `Check owner ending ${tail(owner)}`;
        b.addEventListener("click", () => {
          input.value = owner;
          current = null;
          void run();
        });
        return b;
      }),
    );
    next.hidden = !v.next?.length;
    // One text for every outcome: a post says nothing about the poster's key or address.
    const text = SHARE_TEXT;
    const x = $<HTMLAnchorElement>("kc-share-x")!;
    x.href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
    result.hidden = false;
    result.focus({ preventScroll: true });
    result.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const tail = (a: string) => (a.length > 8 ? a.slice(-4) : a);

init();
