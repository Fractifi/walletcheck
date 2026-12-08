// Vercel Web Analytics: it counts visits on this site and sets no cookies. Vercel's script sends
// the page's whole URL, and a link made with "Share with my address" carries the address after
// the #. So every view is cut to this site and the page's path (no #, no ?) before it leaves
// the browser, and a URL that will not parse is not sent at all.
import { inject, pageview, type BeforeSendEvent } from "@vercel/analytics";

/** The view as Vercel's script will send it, with only the site and the page's path left in its URL. */
export function scrub(event: BeforeSendEvent): BeforeSendEvent | null {
  try {
    const u = new URL(event.url);
    return { ...event, url: u.origin + u.pathname };
  } catch {
    return null;
  }
}

// Astro fills these in at build time; under node --test import.meta.env does not exist.
const env = (read: () => string | undefined) => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

/** Counts one view of this page. scrub is registered before the view is queued. */
export function startAnalytics(): void {
  // Vercel's script also sends document.referrer as it is, and beforeSend cannot change it: a page
  // that passes its full link (an X short link to a shared address, say) would send that. Keep only the site.
  const site = (() => {
    try {
      // An app's referrer (android-app://...) has no web origin: send none.
      const origin = new URL(document.referrer).origin;
      return origin === "null" ? "" : origin + "/";
    } catch {
      return "";
    }
  })();
  Object.defineProperty(document, "referrer", { configurable: true, get: () => site });
  const basePath = env(() => import.meta.env.PUBLIC_VERCEL_OBSERVABILITY_BASEPATH);
  inject(
    {
      framework: "astro",
      disableAutoTrack: true,
      beforeSend: scrub,
      ...(basePath ? { basePath } : {}),
    },
    env(() => import.meta.env.PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG),
  );
  pageview({ route: location.pathname, path: location.pathname });
}
