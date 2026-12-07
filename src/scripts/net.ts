// Every request the key check makes goes through here: the visitor's browser straight to a
// public block explorer, with no cookies, no referrer and a time limit. Nothing goes to
// our servers. vercel.json's Content-Security-Policy lists the same hosts, so a host
// added here and not there fails closed.

const TIMEOUT_MS = 12_000;

export class LookupError extends Error {}

async function call(url: string, init: RequestInit): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: ctl.signal,
    });
    if (!res.ok) throw new LookupError(`${new URL(url).host} answered ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e instanceof LookupError) throw e;
    const why = (e as Error).name === "AbortError" ? "took too long to answer" : "could not be reached";
    throw new LookupError(`${new URL(url).host} ${why}`);
  } finally {
    clearTimeout(timer);
  }
}

export const getJson = (url: string) => call(url, { method: "GET" });

export const postJson = (url: string, body: unknown) =>
  call(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** JSON-RPC 2.0, one call. */
export async function rpc(url: string, method: string, params: unknown[]): Promise<unknown> {
  const r = (await postJson(url, { jsonrpc: "2.0", id: 1, method, params })) as { result?: unknown; error?: { message?: string } };
  if (r.error) throw new LookupError(`${new URL(url).host}: ${r.error.message ?? "error"}`);
  return r.result;
}
