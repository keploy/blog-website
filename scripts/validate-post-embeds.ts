/**
 * validate-post-embeds.ts
 *
 * Static + smoke guard ensuring WordPress post HTML rendered through
 * components/post-body.tsx is always routed through sanitizePostEmbeds()
 * before dangerouslySetInnerHTML so raw YouTube or other third-party <iframe>
 * tags can never render ungated on page load.
 *
 * USAGE:
 *   npm run validate:embeds
 */

import fs from "node:fs";
import path from "node:path";
import { sanitizePostEmbeds } from "../lib/sanitize-post-embeds";

export function validatePostBodyEmbedWiring(source: string): string[] {
  const errors: string[] = [];

  if (!/import\s*\{[^}]*\bsanitizePostEmbeds\b[^}]*\}\s*from\s*["'][^"']*sanitize-post-embeds["']/.test(source)) {
    errors.push("components/post-body.tsx must import sanitizePostEmbeds from lib/sanitize-post-embeds");
  }

  if (!/import\s*\{[^}]*\bmountYouTubeEmbed\b[^}]*\}\s*from\s*["'][^"']*sanitize-post-embeds["']/.test(source)) {
    errors.push("components/post-body.tsx must import mountYouTubeEmbed from lib/sanitize-post-embeds");
  }

  const sanitizeCallIndex = source.search(/\bsanitizePostEmbeds\s*\(/);
  if (sanitizeCallIndex === -1) {
    errors.push("components/post-body.tsx must call sanitizePostEmbeds(...) on post HTML");
  }

  const replacedContentStart = source.indexOf("const replacedContent = useMemo(");
  const parsedPartsStart = source.indexOf("const { parts: parsedParts");
  if (replacedContentStart === -1 || parsedPartsStart === -1) {
    errors.push("components/post-body.tsx structure changed: expected replacedContent and parsedParts memos");
  } else if (
    sanitizeCallIndex === -1 ||
    sanitizeCallIndex < replacedContentStart ||
    sanitizeCallIndex > parsedPartsStart
  ) {
    errors.push("sanitizePostEmbeds(...) must run synchronously inside replacedContent before parsedParts / dangerouslySetInnerHTML");
  }

  const dangerousMatches = source.match(/dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*([^}]+)\}\}/g) || [];
  if (dangerousMatches.length === 0) {
    errors.push("components/post-body.tsx has no dangerouslySetInnerHTML sites to verify");
  }
  const allowedExprs = new Set(["beforeAndBlock", "injectInline(html)"]);
  for (const m of dangerousMatches) {
    const exprMatch = m.match(/__html\s*:\s*([^}]+)\}\}/);
    const expr = exprMatch ? exprMatch[1].trim() : "";
    if (!allowedExprs.has(expr)) {
      errors.push(`unexpected dangerouslySetInnerHTML expression "${expr}" — route raw HTML through replacedContent + sanitizePostEmbeds`);
    }
  }

  if (!/mountYouTubeEmbed\s*\(/.test(source)) {
    errors.push("components/post-body.tsx must wire mountYouTubeEmbed(...) for click-to-play YouTube embeds");
  }

  if (!/data-keploy-yt-embed/.test(source)) {
    errors.push("components/post-body.tsx must delegate clicks on [data-keploy-yt-embed] triggers");
  }

  if (/youtube\.com\/embed/i.test(source)) {
    errors.push("components/post-body.tsx must not statically reference youtube.com/embed");
  }

  return errors;
}

export function runEmbedSmokeChecks(): string[] {
  const errors: string[] = [];
  const samples = [
    '<p>Intro</p><iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4" frameborder="0" allowfullscreen></iframe>',
    '<iframe src="https://codepen.io/keploy/embed/demo"></iframe>',
    '<iframe src="javascript:alert(1)"></iframe>',
  ];

  for (const sample of samples) {
    const out = sanitizePostEmbeds(sample);
    if (/<iframe\b/i.test(out)) {
      errors.push(`sanitizePostEmbeds left a raw <iframe> for sample: ${sample}`);
    }
    if (/javascript:/i.test(out)) {
      errors.push(`sanitizePostEmbeds left a javascript: URI for sample: ${sample}`);
    }
  }

  return errors;
}

function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const postBodyPath = path.join(repoRoot, "components/post-body.tsx");
  const source = fs.readFileSync(postBodyPath, "utf8");

  const errors = [
    ...validatePostBodyEmbedWiring(source),
    ...runEmbedSmokeChecks(),
  ];

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`ERROR ${err}`);
    }
    process.exit(1);
  }

  console.log("ok  components/post-body.tsx routes raw HTML through sanitizePostEmbeds before dangerouslySetInnerHTML.");
}

if (require.main === module) {
  main();
}
