import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";

const PROTECT = /<(script|style|pre|textarea)\b[^>]*>.*?<\/\1>/gis;
const COMMENT = /<!--.*?-->/gs;

async function walkHtml(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkHtml(path)));
    else if (extname(entry.name) === ".html") out.push(path);
  }
  return out;
}

function stripComments(html: string): string {
  const vault: string[] = [];
  html = html.replace(PROTECT, (m) => {
    vault.push(m);
    return `\0PROTECT${vault.length - 1}\0`;
  });
  html = html.replace(COMMENT, "");
  html = html.replace(/\n[ \t]*\n[ \t]*\n+/g, "\n\n");
  for (let i = 0; i < vault.length; i++) {
    html = html.replace(`\0PROTECT${i}\0`, vault[i]);
  }
  return html;
}

export function stripHtmlComments(): AstroIntegration {
  return {
    name: "strip-html-comments",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        const files = await walkHtml(fileURLToPath(dir));
        let comments = 0;
        for (const file of files) {
          let html = await readFile(file, "utf8");
          const before = (html.match(COMMENT) || []).length;
          html = stripComments(html);
          comments += before;
          await writeFile(file, html);
        }
        logger.info(
          `stripped comments from ${files.length} pages (${comments} comments)`,
        );
      },
    },
  };
}
