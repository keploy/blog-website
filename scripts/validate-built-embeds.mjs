/**
 * validate-built-embeds.mjs
 *
 * Build-time verification gate that recursively scans every built Next.js HTML
 * page under `.next/server/pages/` (and `.next/server/app/` when present) after
 * `next build` (including Critters CSS optimization) and fails the build if ANY
 * raw `<iframe>`, `<object>`, or `<embed>` tag appears in built HTML.
 *
 * USAGE:
 *   npm run validate:built-embeds
 *   node scripts/validate-built-embeds.mjs [path-to-.next-dir]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RAW_EMBED_TAG_RE = /<\/?(?:iframe|object|embed)\b/i;

export function validateBuiltHtmlContent(relPath, html) {
  const errors = [];
  const match = RAW_EMBED_TAG_RE.exec(html);
  if (match) {
    const start = Math.max(0, match.index - 40);
    const end = Math.min(html.length, match.index + 120);
    const snippet = html.slice(start, end).replace(/\s+/g, " ");
    errors.push(
      `built HTML "${relPath}" contains raw embed tag "${match[0]}" near: ${JSON.stringify(snippet)}`,
    );
  }
  return errors;
}

function collectHtmlFiles(dir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectHtmlFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      out.push(fullPath);
    }
  }
}

export function validateBuiltEmbeds(nextDir) {
  const errors = [];
  const serverDir = path.join(nextDir, "server");
  const candidateDirs = [
    path.join(serverDir, "pages"),
    path.join(serverDir, "app"),
  ].filter((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());

  if (candidateDirs.length === 0) {
    errors.push(
      `built HTML scan directory not found under "${serverDir}" (expected pages/ or app/)`,
    );
    return { filesScanned: 0, errors };
  }

  const htmlFiles = [];
  for (const dir of candidateDirs) {
    collectHtmlFiles(dir, htmlFiles);
  }
  htmlFiles.sort();

  if (htmlFiles.length === 0) {
    errors.push(`no built .html files found under "${serverDir}"`);
    return { filesScanned: 0, errors };
  }

  for (const absPath of htmlFiles) {
    const relPath = path.relative(nextDir, absPath).split(path.sep).join("/");
    const html = fs.readFileSync(absPath, "utf8");
    errors.push(...validateBuiltHtmlContent(relPath, html));
  }

  return { filesScanned: htmlFiles.length, errors };
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, "..");
  const nextDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(repoRoot, ".next");

  const { filesScanned, errors } = validateBuiltEmbeds(nextDir);
  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`ERROR ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `ok  validated ${filesScanned} built HTML page(s) in ${path.relative(repoRoot, nextDir) || ".next"}: 0 raw iframe/object/embed tags found.`,
  );
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main();
}
