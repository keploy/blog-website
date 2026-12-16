/**
 * Unit tests for self-hosted local web fonts in pages/_app.tsx.
 *
 * Run via: `npm run test:unit`
 *
 * Pins the build-reliability invariant that keeps Next.js 14.2.x builds from
 * depending on live Google Fonts downloads (`next/font/google`), which fail
 * intermittently on CI runners.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = process.cwd();
const APP_PATH = path.join(REPO_ROOT, "pages", "_app.tsx");
const WOFF2_MAGIC = Buffer.from("wOF2", "ascii");
const SOURCE_DIRS = ["pages", "components", "lib", "hooks", "utils", "services"];
const SOURCE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      collectSourceFiles(fullPath, acc);
    } else if (SOURCE_EXTS.has(path.extname(entry))) {
      acc.push(fullPath);
    }
  }
  return acc;
}

test("pages/_app.tsx uses next/font/local and zero source files import next/font/google", () => {
  const appSource = readFileSync(APP_PATH, "utf8");
  assert.match(
    appSource,
    /from\s+['"]next\/font\/local['"]/,
    "pages/_app.tsx must import localFont from next/font/local"
  );

  for (const dir of SOURCE_DIRS) {
    for (const filePath of collectSourceFiles(path.join(REPO_ROOT, dir))) {
      const source = readFileSync(filePath, "utf8");
      assert.doesNotMatch(
        source,
        /next\/font\/google/,
        `${path.relative(REPO_ROOT, filePath)} must not import next/font/google`
      );
    }
  }
});

test("pages/_app.tsx preserves all three font CSS variables, DM Sans italic, and lexend preload: false", () => {
  const appSource = readFileSync(APP_PATH, "utf8");
  for (const cssVar of ["--font-baloo", "--font-dm-sans", "--font-lexend"]) {
    assert.ok(
      appSource.includes(cssVar),
      `pages/_app.tsx must preserve CSS variable ${cssVar}`
    );
  }
  assert.match(
    appSource,
    /style:\s*['"]italic['"]/,
    "pages/_app.tsx must preserve DM Sans italic face"
  );
  assert.match(
    appSource,
    /const\s+lexend\s*=\s*localFont\([\s\S]*?preload:\s*false/,
    "lexend must keep preload: false so below-the-fold promo font stays off the critical path"
  );
});

test("every .woff2 path referenced in pages/_app.tsx exists and has valid wOF2 magic bytes", () => {
  const appSource = readFileSync(APP_PATH, "utf8");
  const matches = Array.from(
    appSource.matchAll(/['"]([^'"]+\.woff2)['"]/g),
    (m) => m[1]
  );

  assert.ok(
    matches.length >= 4,
    `expected at least 4 local .woff2 references in pages/_app.tsx, found ${matches.length}`
  );

  const uniquePaths = Array.from(new Set(matches));
  for (const relPath of uniquePaths) {
    const absPath = path.resolve(path.dirname(APP_PATH), relPath);
    assert.ok(
      existsSync(absPath),
      `referenced font file does not exist: ${relPath} (resolved ${absPath})`
    );

    const buf = readFileSync(absPath);
    assert.ok(
      buf.length > 1024,
      `font file ${relPath} is unexpectedly small (${buf.length} bytes)`
    );
    assert.ok(
      buf.subarray(0, 4).equals(WOFF2_MAGIC),
      `font file ${relPath} does not start with valid wOF2 magic bytes`
    );
  }
});

test("vendored fonts include SIL Open Font License 1.1 attribution", () => {
  const licensePath = path.join(REPO_ROOT, "styles", "fonts", "LICENSE.txt");
  assert.ok(existsSync(licensePath), "styles/fonts/LICENSE.txt must exist");
  const text = readFileSync(licensePath, "utf8");
  assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/);
  for (const family of ["Baloo 2", "DM Sans", "Lexend"]) {
    assert.ok(
      text.includes(family),
      `styles/fonts/LICENSE.txt must attribute ${family}`
    );
  }
});
