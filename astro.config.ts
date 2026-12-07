import { defineConfig } from "astro/config";
import { stripHtmlComments } from "./src/integrations/strip-html-comments";

export default defineConfig({
  site: "https://pubkeycheck.greywick.digital",
  trailingSlash: "never",
  build: { format: "file" },
  integrations: [stripHtmlComments()],
  vite: {
    // Every script ships as a file, never inline: the Content-Security-Policy in vercel.json
    // allows only scripts from this site (script-src 'self'), so an inlined one would be blocked.
    build: { assetsInlineLimit: 0 },
  },
});
