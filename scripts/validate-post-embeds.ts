/**
 * validate-post-embeds.ts
 *
 * Static + smoke guard ensuring WordPress post HTML rendered through
 * components/post-body.tsx is always routed through sanitizePostEmbeds()
 * before dangerouslySetInnerHTML so raw YouTube or other third-party <iframe>
 * tags can never render ungated on page load, and verifying CI runs this guard.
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

  const replacedContentStart = source.indexOf("const replacedContent = useMemo(");
  const parsedPartsStart = source.indexOf("const { parts: parsedParts");
  if (replacedContentStart === -1 || parsedPartsStart === -1 || replacedContentStart >= parsedPartsStart) {
    errors.push("components/post-body.tsx structure changed: expected replacedContent before parsedParts");
  } else {
    const replacedBlock = source.slice(replacedContentStart, parsedPartsStart);
    const assignMatch = /\b([A-Za-z_$][\w$]*)\s*=\s*sanitizePostEmbeds\s*\(/.exec(replacedBlock);
    const directReturnMatch = /\breturn\s+sanitizePostEmbeds\s*\(/.exec(replacedBlock);

    if (!assignMatch && !directReturnMatch) {
      errors.push(
        "components/post-body.tsx must assign or return the result of sanitizePostEmbeds(...) inside replacedContent",
      );
    } else if (assignMatch) {
      const targetVar = assignMatch[1];
      const returnVarRe = new RegExp(`\\breturn\\s+${targetVar}\\s*;`);
      if (!returnVarRe.test(replacedBlock)) {
        errors.push(
          `components/post-body.tsx assigns sanitizePostEmbeds(...) to "${targetVar}" but does not return "${targetVar}" from replacedContent`,
        );
      }
    }
  }

  const totalDangerousCount = (source.match(/\bdangerouslySetInnerHTML\b/g) || []).length;
  const inlineDangerousMatches =
    source.match(/dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*([^}]+)\}\}/g) || [];
  if (totalDangerousCount === 0) {
    errors.push("components/post-body.tsx has no dangerouslySetInnerHTML sites to verify");
  }
  if (totalDangerousCount !== inlineDangerousMatches.length) {
    errors.push(
      `components/post-body.tsx has ${totalDangerousCount} dangerouslySetInnerHTML occurrence(s) but only ${inlineDangerousMatches.length} inline {{ __html: ... }} form(s)`,
    );
  }
  const allowedExprs = new Set(["beforeAndBlock", "injectInline(html)"]);
  for (const m of inlineDangerousMatches) {
    const exprMatch = m.match(/__html\s*:\s*([^}]+)\}\}/);
    const expr = exprMatch ? exprMatch[1].trim() : "";
    if (!allowedExprs.has(expr)) {
      errors.push(
        `unexpected dangerouslySetInnerHTML expression "${expr}" — route raw HTML through replacedContent + sanitizePostEmbeds`,
      );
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

export function validatePlaywrightWorkflowWiring(workflowYaml: string): string[] {
  const errors: string[] = [];

  if (!/^\s*run:\s*npm\s+run\s+validate:embeds\b/m.test(workflowYaml)) {
    errors.push(".github/workflows/playwright.yml must run `npm run validate:embeds`");
  }
  if (!/^\s*run:\s*npm\s+run\s+test:unit\b/m.test(workflowYaml)) {
    errors.push(".github/workflows/playwright.yml must run `npm run test:unit`");
  }

  return errors;
}

export function runEmbedSmokeChecks(): string[] {
  const errors: string[] = [];
  const samples = [
    '<p>Intro</p><iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4" frameborder="0" allowfullscreen></iframe>',
    '<iframe src="https://codepen.io/keploy/embed/demo"></iframe>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<!--><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<!---><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<!-- wp:html --!><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- /wp:html -->',
    '<iframe title=Keploy\'s src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Don\'t drop prose.</p>',
    '<iframe title="unclosed src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<iframe title="Check src=\'https://evil.example/phish\'" src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
  ];

  for (const sample of samples) {
    const out = sanitizePostEmbeds(sample);
    if (/<iframe\b/i.test(out)) {
      errors.push(`sanitizePostEmbeds left a raw <iframe> for sample: ${sample}`);
    }
    if (/javascript:/i.test(out)) {
      errors.push(`sanitizePostEmbeds left a javascript: URI for sample: ${sample}`);
    }
    if (/href="https:\/\/evil\.example/i.test(out)) {
      errors.push(`sanitizePostEmbeds allowed src hijacking for sample: ${sample}`);
    }
  }

  return errors;
}

function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const postBodyPath = path.join(repoRoot, "components/post-body.tsx");
  const workflowPath = path.join(repoRoot, ".github/workflows/playwright.yml");
  const postBodySource = fs.readFileSync(postBodyPath, "utf8");
  const workflowSource = fs.readFileSync(workflowPath, "utf8");

  const errors = [
    ...validatePostBodyEmbedWiring(postBodySource),
    ...validatePlaywrightWorkflowWiring(workflowSource),
    ...runEmbedSmokeChecks(),
  ];

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`ERROR ${err}`);
    }
    process.exit(1);
  }

  console.log(
    "ok  components/post-body.tsx routes raw HTML through sanitizePostEmbeds before dangerouslySetInnerHTML and CI runs validate:embeds.",
  );
}

if (require.main === module) {
  main();
}
