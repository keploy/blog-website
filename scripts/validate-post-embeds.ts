/**
 * validate-post-embeds.ts
 *
 * Static AST + CSP + smoke guard ensuring WordPress post HTML rendered through
 * components/post-body.tsx sanitizes EVERY dangerouslySetInnerHTML sink via
 * sanitizePostEmbeds() so raw YouTube or other third-party <iframe>, <object>,
 * or <embed> tags can never render ungated on page load, verifying CSP blocks
 * plugins and non-nocookie YouTube frames, and verifying CI runs this guard.
 *
 * USAGE:
 *   npm run validate:embeds
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { defaultTreeAdapter, html as parse5Html, parseFragment } from "parse5";
import { sanitizePostEmbeds } from "../lib/sanitize-post-embeds";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CrittersModule: any = require("critters");
const Critters = CrittersModule.default || CrittersModule;

const HTML_NS = parse5Html.NS.HTML;
const EMBED_TAG_NAMES = new Set(["iframe", "object", "embed"]);
const RAW_EMBED_TAG_RE = /<\/?(?:iframe|object|embed)\b/i;
const SKIP_SCAN_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  "tests",
  "scripts",
  "playwright-report",
  "test-results",
  "out",
  "coverage",
  "public",
]);
const SOURCE_FILE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx"]);

function parseDivFragment(markup: string, scriptingEnabled: boolean) {
  const divContext = defaultTreeAdapter.createElement("div", HTML_NS, []);
  return parseFragment(divContext, markup, { scriptingEnabled });
}

function unwrapParens(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (ts.isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
}

function isCallToIdentifier(expr: ts.Expression, identName: string): boolean {
  const inner = unwrapParens(expr);
  return (
    ts.isCallExpression(inner) &&
    ts.isIdentifier(inner.expression) &&
    inner.expression.text === identName &&
    inner.arguments.length >= 1
  );
}

function isEmptyStringLiteral(expr: ts.Expression): boolean {
  const inner = unwrapParens(expr);
  return (
    (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) &&
    inner.text === ""
  );
}

function isAssignmentOperatorKind(kind: ts.SyntaxKind): boolean {
  return (
    kind >= ts.SyntaxKind.FirstAssignment &&
    kind <= ts.SyntaxKind.LastAssignment
  );
}

function collectBindingIdentifiers(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
    return;
  }
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) {
        collectBindingIdentifiers(el.name, out);
      }
    }
  }
}

function isAllowedDangerousHtmlExpr(
  expr: ts.Expression,
  sanitizeLocalName: string | null,
): boolean {
  if (!sanitizeLocalName) {
    return false;
  }
  // Require direct sanitizePostEmbeds(...) wrapping right at EVERY
  // dangerouslySetInnerHTML sink so post-sanitization regex splits
  // (.split()/.slice()/.replace()) cannot re-open comments, <textarea>,
  // or attributes into live embed markup.
  return isCallToIdentifier(expr, sanitizeLocalName);
}

function getPropertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
    return name.text;
  }
  return null;
}

export function validatePostBodyEmbedWiring(source: string): string[] {
  const errors: string[] = [];
  const sf = ts.createSourceFile(
    "post-body.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  // 1. Verify real ImportDeclaration bindings from *sanitize-post-embeds*
  let sanitizeLocalName: string | null = null;
  let mountLocalName: string | null = null;

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    if (!stmt.moduleSpecifier.text.includes("sanitize-post-embeds")) continue;
    const namedBindings = stmt.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) continue;

    for (const spec of namedBindings.elements) {
      const importedName = spec.propertyName ? spec.propertyName.text : spec.name.text;
      const localName = spec.name.text;
      if (importedName === "sanitizePostEmbeds") {
        sanitizeLocalName = localName;
      } else if (importedName === "mountYouTubeEmbed") {
        mountLocalName = localName;
      }
    }
  }

  if (!sanitizeLocalName) {
    errors.push(
      "components/post-body.tsx must import sanitizePostEmbeds from lib/sanitize-post-embeds",
    );
  }
  if (!mountLocalName) {
    errors.push(
      "components/post-body.tsx must import mountYouTubeEmbed from lib/sanitize-post-embeds",
    );
  }

  // 2. Locate PostBody component and walk its AST directly
  let postBodyFunc: ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | null =
    null;

  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === "PostBody" && stmt.body) {
      postBodyFunc = stmt;
      break;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text === "PostBody" &&
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
        ) {
          postBodyFunc = decl.initializer;
          break;
        }
      }
    }
  }

  if (!postBodyFunc) {
    errors.push("components/post-body.tsx must define the PostBody component");
    return errors;
  }

  const protectedNames = new Set<string>();
  if (sanitizeLocalName) protectedNames.add(sanitizeLocalName);
  if (mountLocalName) protectedNames.add(mountLocalName);

  // 3. Walk the entire file AST for shadowing, dangerouslySetInnerHTML sinks,
  //    and static youtube.com/embed references, and walk PostBody specifically
  //    for replacedContent = useMemo(...), mountYouTubeEmbed calls, and triggers.
  let replacedMemoBody: ts.Block | null = null;
  let foundMountCall = false;
  let foundYtTriggerSelector = false;
  let foundStaticYoutubeEmbed = false;
  let dangerousCount = 0;

  const checkShadowing = (name: ts.BindingName) => {
    const ids: string[] = [];
    collectBindingIdentifiers(name, ids);
    for (const id of ids) {
      if (protectedNames.has(id)) {
        errors.push(
          `components/post-body.tsx locally shadows imported "${id}"`,
        );
      }
    }
  };

  const visitFile = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      return;
    }

    if (ts.isVariableDeclaration(node)) {
      checkShadowing(node.name);
    } else if (ts.isParameter(node)) {
      checkShadowing(node.name);
    } else if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node !== postBodyFunc &&
      node.name &&
      protectedNames.has(node.name.text)
    ) {
      errors.push(
        `components/post-body.tsx locally shadows imported "${node.name.text}"`,
      );
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (/youtube\.com\/embed/i.test(node.text)) {
        foundStaticYoutubeEmbed = true;
      }
    } else if (
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      if (/youtube\.com\/embed/i.test(node.text)) {
        foundStaticYoutubeEmbed = true;
      }
    }

    if (ts.isJsxAttribute(node) && node.name.getText(sf) === "dangerouslySetInnerHTML") {
      dangerousCount++;
      const init = node.initializer;
      if (!init || !ts.isJsxExpression(init) || !init.expression) {
        errors.push(
          "components/post-body.tsx has dangerouslySetInnerHTML without an inline {{ __html: ... }} object literal",
        );
      } else {
        const expr = unwrapParens(init.expression);
        if (!ts.isObjectLiteralExpression(expr) || expr.properties.length !== 1) {
          errors.push(
            "components/post-body.tsx has indirect or non-literal dangerouslySetInnerHTML expression",
          );
        } else {
          const prop = expr.properties[0];
          if (!ts.isPropertyAssignment(prop) || getPropertyNameText(prop.name) !== "__html") {
            errors.push(
              "components/post-body.tsx dangerouslySetInnerHTML object must assign a single __html property",
            );
          } else if (!isAllowedDangerousHtmlExpr(prop.initializer, sanitizeLocalName)) {
            errors.push(
              `dangerouslySetInnerHTML expression "${prop.initializer.getText(sf)}" must directly wrap its HTML string in ${sanitizeLocalName || "sanitizePostEmbeds"}(...)`,
            );
          }
        }
      }
    }

    ts.forEachChild(node, visitFile);
  };

  visitFile(sf);

  const visitPostBody = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "replacedContent" &&
      node.initializer
    ) {
      const init = unwrapParens(node.initializer);
      if (
        ts.isCallExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === "useMemo" &&
        init.arguments.length >= 1
      ) {
        const cb = unwrapParens(init.arguments[0]);
        if (
          (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) &&
          ts.isBlock(cb.body)
        ) {
          replacedMemoBody = cb.body;
        }
      }
    }

    if (
      mountLocalName &&
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === mountLocalName
    ) {
      foundMountCall = true;
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (node.text.includes("data-keploy-yt-embed")) {
        foundYtTriggerSelector = true;
      }
    }

    ts.forEachChild(node, visitPostBody);
  };

  visitPostBody(postBodyFunc);

  // 4. Verify every control-flow path inside replacedContent's useMemo body
  //    routes non-empty returns through sanitizePostEmbeds(...) and cannot
  //    invalidate/overwrite the sanitized variable via nested blocks or
  //    compound assignments (+=, ||=, &&=, ??=, etc.).
  if (!replacedMemoBody) {
    errors.push(
      "components/post-body.tsx must compute replacedContent synchronously inside useMemo(() => { ... })",
    );
  } else if (sanitizeLocalName) {
    const sanitizedVars = new Set<string>();
    let foundSanitizedReturn = false;

    const validateReturnNode = (retStmt: ts.ReturnStatement) => {
      if (!retStmt.expression) {
        errors.push(
          "components/post-body.tsx replacedContent contains bare return without sanitized HTML",
        );
        return;
      }
      if (isEmptyStringLiteral(retStmt.expression)) {
        return;
      }
      const retExpr = unwrapParens(retStmt.expression);
      const isDirect = isCallToIdentifier(retExpr, sanitizeLocalName!);
      const isSanitizedVar =
        ts.isIdentifier(retExpr) && sanitizedVars.has(retExpr.text);
      if (isDirect || isSanitizedVar) {
        foundSanitizedReturn = true;
      } else {
        errors.push(
          `components/post-body.tsx replacedContent returns "${retExpr.getText(sf)}" without assigning or returning sanitizePostEmbeds(...)`,
        );
      }
    };

    // Walk nested statements/expressions inside a top-level statement without
    // descending into nested function/arrow closures (whose returns belong to
    // those inner callbacks, not replacedContent).
    const walkNestedFlow = (node: ts.Node) => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) {
        return;
      }
      if (ts.isReturnStatement(node)) {
        validateReturnNode(node);
        return;
      }
      if (
        ts.isBinaryExpression(node) &&
        isAssignmentOperatorKind(node.operatorToken.kind) &&
        ts.isIdentifier(node.left)
      ) {
        // Any nested or compound assignment to a tracked variable invalidates
        // its sanitized status unless it's a direct unconditional top-level `=`
        // handled in the outer statement loop.
        sanitizedVars.delete(node.left.text);
      }
      ts.forEachChild(node, walkNestedFlow);
    };

    for (const stmt of (replacedMemoBody as ts.Block).statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (decl.initializer) {
            walkNestedFlow(decl.initializer);
          }
          if (!ts.isIdentifier(decl.name)) continue;
          if (
            decl.initializer &&
            isCallToIdentifier(decl.initializer, sanitizeLocalName)
          ) {
            sanitizedVars.add(decl.name.text);
          } else {
            sanitizedVars.delete(decl.name.text);
          }
        }
      } else if (
        ts.isExpressionStatement(stmt) &&
        ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(stmt.expression.left)
      ) {
        walkNestedFlow(stmt.expression.right);
        const target = stmt.expression.left.text;
        if (isCallToIdentifier(stmt.expression.right, sanitizeLocalName)) {
          sanitizedVars.add(target);
        } else {
          sanitizedVars.delete(target);
        }
      } else if (ts.isReturnStatement(stmt)) {
        validateReturnNode(stmt);
      } else {
        walkNestedFlow(stmt);
      }
    }

    if (!foundSanitizedReturn) {
      errors.push(
        "components/post-body.tsx must assign or return the result of sanitizePostEmbeds(...) inside replacedContent",
      );
    }
  }

  if (dangerousCount === 0) {
    errors.push("components/post-body.tsx has no dangerouslySetInnerHTML sites to verify");
  }
  if (!foundMountCall) {
    errors.push(
      "components/post-body.tsx must wire mountYouTubeEmbed(...) for click-to-play YouTube embeds",
    );
  }
  if (!foundYtTriggerSelector) {
    errors.push(
      "components/post-body.tsx must delegate clicks on [data-keploy-yt-embed] triggers",
    );
  }
  if (foundStaticYoutubeEmbed) {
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

export function validatePackageBuildWiring(packageJsonSource: string): string[] {
  const errors: string[] = [];
  let parsed: any;
  try {
    parsed = JSON.parse(packageJsonSource);
  } catch (err) {
    errors.push(`package.json is not valid JSON: ${String(err)}`);
    return errors;
  }

  const buildScript = parsed?.scripts?.build;
  if (typeof buildScript !== "string" || !/\bvalidate:built-embeds\b/.test(buildScript)) {
    errors.push('package.json "build" script must invoke `npm run validate:built-embeds`');
  }
  const builtCheckScript = parsed?.scripts?.["validate:built-embeds"];
  if (
    typeof builtCheckScript !== "string" ||
    !builtCheckScript.includes("validate-built-embeds")
  ) {
    errors.push(
      'package.json must define "validate:built-embeds" invoking scripts/validate-built-embeds.mjs',
    );
  }

  return errors;
}

function parseCspDirectives(cspValue: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const rawPart of cspValue.split(";")) {
    const tokens = rawPart.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const [name, ...values] = tokens;
    directives.set(name.toLowerCase(), values);
  }
  return directives;
}

function validateCspPolicyString(label: string, cspValue: string): string[] {
  const errors: string[] = [];
  const directives = parseCspDirectives(cspValue);

  const objectSrc = directives.get("object-src");
  if (!objectSrc || objectSrc.length !== 1 || objectSrc[0].toLowerCase() !== "'none'") {
    errors.push(`${label} Content-Security-Policy must set object-src 'none'`);
  }

  const frameSrc = directives.get("frame-src");
  if (!frameSrc) {
    errors.push(`${label} Content-Security-Policy must define frame-src`);
  } else {
    const normalized = frameSrc.map((t) => t.toLowerCase());
    if (!normalized.includes("https://www.youtube-nocookie.com")) {
      errors.push(
        `${label} Content-Security-Policy frame-src must allow https://www.youtube-nocookie.com`,
      );
    }
    const disallowedYoutube = normalized.filter((token) =>
      /^https?:\/\/(?:[^/]*\.)?(?:youtube\.com|youtu\.be)(?:\/|$)/i.test(token),
    );
    if (disallowedYoutube.length > 0) {
      errors.push(
        `${label} Content-Security-Policy frame-src must not allow non-nocookie YouTube origins: ${disallowedYoutube.join(", ")}`,
      );
    }
  }

  return errors;
}

export function validateCspHeaders(
  nextConfigSource: string,
  vercelJsonSource: string,
): string[] {
  const errors: string[] = [];

  const nextCspMatch = nextConfigSource.match(
    /const\s+contentSecurityPolicy\s*=\s*`([\s\S]*?)`/,
  );
  if (!nextCspMatch) {
    errors.push("next.config.js must define contentSecurityPolicy template literal");
  } else {
    errors.push(...validateCspPolicyString("next.config.js", nextCspMatch[1]));
  }

  let parsedVercel: any;
  try {
    parsedVercel = JSON.parse(vercelJsonSource);
  } catch (err) {
    errors.push(`vercel.json is not valid JSON: ${String(err)}`);
    return errors;
  }

  let foundVercelCsp = false;
  const headerRules = Array.isArray(parsedVercel?.headers) ? parsedVercel.headers : [];
  for (const rule of headerRules) {
    const headers = Array.isArray(rule?.headers) ? rule.headers : [];
    for (const h of headers) {
      if (
        typeof h?.key === "string" &&
        h.key.toLowerCase() === "content-security-policy" &&
        typeof h?.value === "string"
      ) {
        foundVercelCsp = true;
        errors.push(...validateCspPolicyString("vercel.json", h.value));
      }
    }
  }
  if (!foundVercelCsp) {
    errors.push("vercel.json must define a Content-Security-Policy header");
  }

  return errors;
}

function getScriptKindForPath(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function getEnclosingJsxElement(
  attr: ts.JsxAttribute,
): ts.JsxOpeningElement | ts.JsxSelfClosingElement | null {
  let cur: ts.Node | undefined = attr.parent;
  while (cur) {
    if (ts.isJsxOpeningElement(cur) || ts.isJsxSelfClosingElement(cur)) {
      return cur;
    }
    cur = cur.parent;
  }
  return null;
}

function getJsxStringAttrValue(
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  attrName: string,
  sf: ts.SourceFile,
): string | null {
  for (const prop of el.attributes.properties) {
    if (!ts.isJsxAttribute(prop) || prop.name.getText(sf) !== attrName) continue;
    if (!prop.initializer) return null;
    if (ts.isStringLiteral(prop.initializer)) return prop.initializer.text;
    if (
      ts.isJsxExpression(prop.initializer) &&
      prop.initializer.expression &&
      (ts.isStringLiteral(prop.initializer.expression) ||
        ts.isNoSubstitutionTemplateLiteral(prop.initializer.expression))
    ) {
      return prop.initializer.expression.text;
    }
  }
  return null;
}

function resolveStaticStringExpr(
  expr: ts.Expression,
  staticStringConsts: Map<string, string>,
): string | null {
  const inner = unwrapParens(expr);
  if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
    return inner.text;
  }
  if (ts.isIdentifier(inner) && staticStringConsts.has(inner.text)) {
    return staticStringConsts.get(inner.text)!;
  }
  if (ts.isTemplateExpression(inner)) {
    let out = inner.head.text;
    for (const span of inner.templateSpans) {
      const part = resolveStaticStringExpr(span.expression, staticStringConsts);
      if (part === null) return null;
      out += part + span.literal.text;
    }
    return out;
  }
  return null;
}

function isDetachedTextareaDecodeTarget(
  target: ts.Expression,
  enclosingFn: ts.Node | null,
): boolean {
  if (!ts.isIdentifier(target) || !enclosingFn) return false;
  const varName = target.text;
  let createdAsTextarea = false;

  const scan = (node: ts.Node) => {
    if (createdAsTextarea) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === varName &&
      node.initializer
    ) {
      const init = unwrapParens(node.initializer);
      if (
        ts.isCallExpression(init) &&
        ts.isPropertyAccessExpression(init.expression) &&
        ts.isIdentifier(init.expression.expression) &&
        init.expression.expression.text === "document" &&
        init.expression.name.text === "createElement" &&
        init.arguments.length === 1 &&
        ts.isStringLiteral(init.arguments[0]) &&
        init.arguments[0].text.toLowerCase() === "textarea"
      ) {
        createdAsTextarea = true;
        return;
      }
    }
    ts.forEachChild(node, scan);
  };

  scan(enclosingFn);
  return createdAsTextarea;
}

export function validateSourceFileHtmlSinks(relPath: string, source: string): string[] {
  const errors: string[] = [];
  const sf = ts.createSourceFile(
    relPath,
    source,
    ts.ScriptTarget.Latest,
    true,
    getScriptKindForPath(relPath),
  );

  let sanitizeLocalName: string | null = null;
  let jsonLdLocalName: string | null = null;
  const staticStringConsts = new Map<string, string>();

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const mod = stmt.moduleSpecifier.text;
      const namedBindings = stmt.importClause?.namedBindings;
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const spec of namedBindings.elements) {
          const importedName = spec.propertyName ? spec.propertyName.text : spec.name.text;
          const localName = spec.name.text;
          if (mod.includes("sanitize-post-embeds") && importedName === "sanitizePostEmbeds") {
            sanitizeLocalName = localName;
          } else if (mod.includes("utils/seo") && importedName === "safeJsonLdStringify") {
            jsonLdLocalName = localName;
          }
        }
      }
    } else if (
      ts.isVariableStatement(stmt) &&
      (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0
    ) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          const init = unwrapParens(decl.initializer);
          if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
            staticStringConsts.set(decl.name.text, init.text);
          }
        }
      }
    }
  }

  const protectedNames = new Set<string>();
  if (sanitizeLocalName) protectedNames.add(sanitizeLocalName);
  if (jsonLdLocalName) protectedNames.add(jsonLdLocalName);

  const checkShadowing = (name: ts.BindingName) => {
    const ids: string[] = [];
    collectBindingIdentifiers(name, ids);
    for (const id of ids) {
      if (protectedNames.has(id)) {
        errors.push(`${relPath} locally shadows imported "${id}"`);
      }
    }
  };

  const visit = (node: ts.Node, enclosingFn: ts.Node | null) => {
    if (ts.isImportDeclaration(node)) {
      return;
    }

    const nextEnclosingFn = ts.isFunctionLike(node) ? node : enclosingFn;

    if (ts.isVariableDeclaration(node)) {
      checkShadowing(node.name);
    } else if (ts.isParameter(node)) {
      checkShadowing(node.name);
    } else if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.name &&
      protectedNames.has(node.name.text)
    ) {
      errors.push(`${relPath} locally shadows imported "${node.name.text}"`);
    }

    if (ts.isJsxAttribute(node) && node.name.getText(sf) === "dangerouslySetInnerHTML") {
      const init = node.initializer;
      if (!init || !ts.isJsxExpression(init) || !init.expression) {
        errors.push(
          `${relPath} has dangerouslySetInnerHTML without an inline {{ __html: ... }} object literal`,
        );
      } else {
        const expr = unwrapParens(init.expression);
        if (!ts.isObjectLiteralExpression(expr) || expr.properties.length !== 1) {
          errors.push(
            `${relPath} has indirect or non-literal dangerouslySetInnerHTML expression`,
          );
        } else {
          const prop = expr.properties[0];
          if (!ts.isPropertyAssignment(prop) || getPropertyNameText(prop.name) !== "__html") {
            errors.push(
              `${relPath} dangerouslySetInnerHTML object must assign a single __html property`,
            );
          } else {
            const htmlExpr = prop.initializer;
            const jsxEl = getEnclosingJsxElement(node);
            const tagName = jsxEl ? jsxEl.tagName.getText(sf) : "";
            const isDirectSanitize =
              sanitizeLocalName !== null && isCallToIdentifier(htmlExpr, sanitizeLocalName);

            if (
              tagName === "script" &&
              jsxEl &&
              getJsxStringAttrValue(jsxEl, "type", sf)?.toLowerCase() ===
                "application/ld+json"
            ) {
              if (!jsonLdLocalName || !isCallToIdentifier(htmlExpr, jsonLdLocalName)) {
                errors.push(
                  `${relPath} JSON-LD <script> dangerouslySetInnerHTML must directly call safeJsonLdStringify(...)`,
                );
              }
            } else if (tagName === "Script" || tagName === "noscript") {
              if (!isDirectSanitize) {
                const staticText = resolveStaticStringExpr(htmlExpr, staticStringConsts);
                if (staticText === null) {
                  errors.push(
                    `${relPath} <${tagName}> dangerouslySetInnerHTML "${htmlExpr.getText(sf)}" must be a static literal or wrapped in sanitizePostEmbeds(...)`,
                  );
                } else if (RAW_EMBED_TAG_RE.test(staticText)) {
                  errors.push(
                    `${relPath} <${tagName}> dangerouslySetInnerHTML static literal must not contain raw embed tags`,
                  );
                }
              }
            } else if (!isDirectSanitize) {
              errors.push(
                `${relPath} dangerouslySetInnerHTML expression "${htmlExpr.getText(sf)}" must directly wrap its HTML string in sanitizePostEmbeds(...)`,
              );
            }
          }
        }
      }
    }

    if (
      ts.isBinaryExpression(node) &&
      isAssignmentOperatorKind(node.operatorToken.kind) &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "innerHTML"
    ) {
      const rhs = node.right;
      const isDirectSanitize =
        sanitizeLocalName !== null && isCallToIdentifier(rhs, sanitizeLocalName);
      if (!isDirectSanitize && !isDetachedTextareaDecodeTarget(node.left.expression, enclosingFn)) {
        errors.push(
          `${relPath} innerHTML assignment "${node.getText(sf)}" must directly wrap its HTML string in sanitizePostEmbeds(...)`,
        );
      }
    }

    ts.forEachChild(node, (child) => visit(child, nextEnclosingFn));
  };

  visit(sf, null);
  return errors;
}

export function validateRepoHtmlSinks(repoRoot: string): string[] {
  const errors: string[] = [];
  const files: string[] = [];

  const walkDir = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(entry.name)) continue;
        walkDir(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SOURCE_FILE_EXTS.has(ext)) {
          files.push(path.join(dir, entry.name));
        }
      }
    }
  };

  walkDir(repoRoot);
  files.sort();

  for (const absPath of files) {
    const relPath = path.relative(repoRoot, absPath).split(path.sep).join("/");
    const source = fs.readFileSync(absPath, "utf8");
    if (!source.includes("dangerouslySetInnerHTML") && !source.includes("innerHTML")) {
      continue;
    }
    errors.push(...validateSourceFileHtmlSinks(relPath, source));
  }

  return errors;
}

function fragmentContainsHtmlEmbed(html: string, scriptingEnabled: boolean): boolean {
  const frag = parseDivFragment(html, scriptingEnabled);
  let found = false;
  const walk = (node: any) => {
    if (found || !node) return;
    if (EMBED_TAG_NAMES.has(node.tagName) && node.namespaceURI === HTML_NS) {
      found = true;
      return;
    }
    if (node.tagName === "template" && node.namespaceURI === HTML_NS && node.content) {
      walk(node.content);
    }
    if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) walk(child);
    }
  };
  walk(frag);
  return found;
}

export function runEmbedSmokeChecks(): string[] {
  const errors: string[] = [];
  const mxssLayer =
    '<iframe src="https://example.org/layer"></iframe><form><math><mtext></form><form><mglyph><style></math>';
  const deepMxssIframeChain =
    mxssLayer.repeat(14) +
    '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';
  const deepMxssObjectChain =
    mxssLayer.repeat(14) +
    '<object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object>';
  const deepMxssEmbedChain =
    mxssLayer.repeat(14) +
    '<embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html">';

  const samples = [
    '<p>Intro</p><iframe width="560" height="315" src="https://www.youtube.com/embed/PUgwmeYPKR4" frameborder="0" allowfullscreen></iframe>',
    '<iframe src="https://codepen.io/keploy/embed/demo"></iframe>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html" width="560" height="315"></object>',
    '<embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html" width="560" height="315">',
    '<object data="https://codepen.io/keploy/embed/demo" type="text/html"></object>',
    '<embed src="https://codepen.io/keploy/embed/demo" type="text/html">',
    '<object data="javascript:alert(1)"></object>',
    '<embed src="javascript:alert(1)">',
    '<col><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Post body.</p>',
    'Intro text <col><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Post body.</p>',
    '<!-- wp:html --><col><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Post body.</p>',
    '<COL SPAN=2><IFRAME TITLE=x SRC=https://www.youtube.com/embed/PUgwmeYPKR4></IFRAME>',
    '<td><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<tr><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<caption><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<colgroup><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<frame><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<col><object data="https://www.youtube.com/embed/PUgwmeYPKR4"></object>',
    '<col><embed src="https://www.youtube.com/embed/PUgwmeYPKR4">',
    '<noscript><col><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></noscript>',
    '<select><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></select>',
    '<select><option>x<iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></option></select>',
    '<select><div><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></div></select>',
    '<table><tr><td><select><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></select></td></tr></table>',
    '<table><select><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></select></table>',
    '<select><button><selectedcontent></selectedcontent></button><option selected>v<iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></option></select>',
    '<select><object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object></select>',
    '<select><embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></select>',
    '<p><textarea></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></textarea></p>',
    '<p><xmp></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></xmp></p>',
    '<p><noembed></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></noembed></p>',
    '<p><noframes></p><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></noframes></p>',
    '<textarea></div><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></textarea>',
    '<p><textarea></p><object data="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></object></textarea></p>',
    '<p><textarea></p><embed src="https://www.youtube.com/embed/PUgwmeYPKR4" type="text/html"></textarea></p>',
    '<xmp>&lt;/xmp&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</xmp>',
    '<noembed>&lt;/noembed&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</noembed>',
    '<noframes>&lt;/noframes&gt;&lt;iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"&gt;&lt;/iframe&gt;</noframes>',
    '<p>a</p><textarea><pre></textarea><!--</pre><!-- </textarea><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> --><p>b</p>',
    '<p>a</p><style><pre></style><!--</pre><!-- </style><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> --><p>b</p>',
    '<p>a</p><title><pre></title><!--</pre><!-- </title><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> --><p>b</p>',
    '<p>a</p><noscript><pre></noscript><!--</pre><!-- </noscript><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe> --><p>b</p>',
    '<p>a</p><!--<pre>--></pre><textarea>--><iframe src="https://www.youtube-nocookie.com/embed/PUgwmeYPKR4"></iframe></textarea><p>b</p>',
    '<!--><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<!---><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<!-- wp:html --!><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- /wp:html -->',
    '<iframe title=Keploy\'s src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p>Don\'t drop prose.</p>',
    '<iframe title="unclosed src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<iframe title="Check src=\'https://evil.example/phish\'" src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<div title="<!--">Intro</div><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<style>.a::after{content:"<!--";}</style><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<script>const x = "<!--";</script><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<textarea><!--</textarea><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<!<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<?<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '</<!--x><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    `<div ="><iframe src='https://www.youtube.com/embed/PUgwmeYPKR4'></iframe>">`,
    '<script><!-- <script> </script><!-- </script><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<svg><title><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></title></svg>',
    '<svg><style/></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<svg><![CDATA[> <!-- ]]></svg><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<noscript><!--</noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe></noscript>',
    '<math><style/></math><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    '<noscript><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><p title="&lt;/noscript&gt;&lt;iframe src=\'https://www.youtube.com/embed/PUgwmeYPKR4\'&gt;&lt;/iframe&gt;"></p></noscript>',
    '<noscript><a title="</noscript><!--"></a><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe><!-- -->',
    '<iframe src="https://example.org/a"></iframe><form><math><mtext></form><form><mglyph><style></math><iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>',
    deepMxssIframeChain,
    deepMxssObjectChain,
    deepMxssEmbedChain,
  ];

  for (const sample of samples) {
    const out = sanitizePostEmbeds(sample);
    if (RAW_EMBED_TAG_RE.test(out)) {
      errors.push(`sanitizePostEmbeds violated raw-embed-tag output invariant for sample: ${sample.slice(0, 120)}`);
    }
    if (
      fragmentContainsHtmlEmbed(out, true) ||
      fragmentContainsHtmlEmbed(out, false)
    ) {
      errors.push(`sanitizePostEmbeds left a raw embed element for sample: ${sample.slice(0, 120)}`);
    }
    if (sanitizePostEmbeds(out) !== out) {
      errors.push(`sanitizePostEmbeds is not idempotent for sample: ${sample.slice(0, 120)}`);
    }
    if (/javascript:/i.test(out)) {
      errors.push(`sanitizePostEmbeds left a javascript: URI for sample: ${sample.slice(0, 120)}`);
    }
    if (/href="https:\/\/evil\.example/i.test(out)) {
      errors.push(`sanitizePostEmbeds allowed src hijacking for sample: ${sample.slice(0, 120)}`);
    }
  }

  return errors;
}

const FIXTURE_YT = "https://www.youtube.com/embed/PUgwmeYPKR4";
const FIXTURE_NC = "https://www.youtube-nocookie.com/embed/PUgwmeYPKR4";

export const EMBED_SANITIZER_FIXTURES: Readonly<Record<string, string>> = {
  "split-comment-iframe": `<h2>Intro</h2><p>Before.</p><!-- old section <pre>x</pre> <iframe src="${FIXTURE_YT}"></iframe> --><p>After.</p>`,
  "split-textarea-iframe": `<h2>Intro</h2><textarea><pre>x</pre><iframe src="${FIXTURE_YT}"></iframe></textarea><p>After.</p>`,
  "split-attr-iframe": `<h2>Intro</h2><p><a title="<pre>x</pre><iframe src='${FIXTURE_YT}'></iframe>">t</a></p><p>After.</p>`,
  "object-youtube": `<h2>Intro</h2><p><object data="${FIXTURE_YT}" type="text/html" width="560" height="315"></object></p>`,
  "embed-youtube": `<h2>Intro</h2><p><embed src="${FIXTURE_YT}" type="text/html" width="560" height="315"></p>`,
  "script-twitter-control": `<h2>Intro</h2><blockquote class="twitter-tweet"><p>t</p><a href="https://twitter.com/keployio/status/1">x</a></blockquote><script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>`,
  "script-gist-control": `<h2>Intro</h2><script src="https://gist.github.com/octocat/6cad326836d38bd3a7ae.js"></script>`,
  "img-ytimg-control": `<h2>Intro</h2><p><img src="https://i.ytimg.com/vi/PUgwmeYPKR4/hqdefault.jpg" alt="thumb"></p>`,
  "case-order-variants": `<h2>Intro</h2><p><IFRAME TITLE="Case" ALLOWFULLSCREEN SRC="https://WWW.YouTube.COM/embed/PUgwmeYPKR4?feature=oembed"></IFRAME></p><p><iframe allow=autoplay title=b src=//youtu.be/PUgwmeYPKR4?t=1m5s></iframe></p><p><iframe src="${FIXTURE_NC}" src="https://evil.example/"></iframe></p><p><iframe src="about:blank" data-src="https://player.vimeo.com/video/76979871"></iframe></p><p><iframe src="https://www.youtube.com/embed/videoseries?list=PLx"></iframe></p>`,
  "title-xss-variants": `<h2>Intro</h2><p><iframe title='"><img src=x onerror="window.__xss=1">' src="${FIXTURE_YT}"></iframe></p><p><iframe src="javascript:window.__xss=2"></iframe><iframe src="https://x.example/a?&quot;&gt;&lt;img src=x onerror=window.__xss=3&gt;"></iframe></p>`,
  "plain-youtube-figure": `<h2>Intro</h2><p>Watch:</p><figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper"><iframe title="Keploy demo" width="500" height="281" src="${FIXTURE_YT}?feature=oembed" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></figure><pre><code>echo hi</code></pre><p>After.</p>`,
  "col-leading-iframe": `<col><iframe width="560" height="315" src="${FIXTURE_YT}" title="Demo" allowfullscreen></iframe><h2>Intro</h2><p>Normal post body continues here.</p>`,
  "col-after-text-iframe": `Intro text <col><iframe src="${FIXTURE_YT}"></iframe><p>Body.</p>`,
  "select-nocookie-iframe": `<h2>Intro</h2><p>Before.</p><select><iframe width="560" height="315" src="${FIXTURE_NC}" title="Demo"></iframe></select><p>After.</p>`,
  "select-youtube-iframe": `<h2>Intro</h2><p>Before.</p><select><iframe src="${FIXTURE_YT}"></iframe></select><p>After.</p>`,
  "select-maps-iframe": `<h2>Intro</h2><select><iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12"></iframe></select><p>After.</p>`,
  "select-option-nocookie-iframe": `<h2>Intro</h2><p><select><option selected>pick<iframe src="${FIXTURE_NC}"></iframe></option></select></p><p>After.</p>`,
  "cross-sink-textarea-nocookie": `<h2>Intro</h2><p>Before.</p><textarea><pre></textarea><!--</pre><!-- </textarea><iframe src="${FIXTURE_NC}"></iframe> --><p>After.</p>`,
  "cross-sink-textarea-youtube": `<h2>Intro</h2><p>Before.</p><textarea><pre></textarea><!--</pre><!-- </textarea><iframe src="${FIXTURE_YT}"></iframe> --><p>After.</p>`,
  "cross-sink-noscript-nocookie": `<h2>Intro</h2><p>Before.</p><noscript><pre></noscript><!--</pre><!-- </noscript><iframe src="${FIXTURE_NC}"></iframe> --><p>After.</p>`,
  "foreign-content-mix": `<h2>Intro</h2><svg><foreignObject><iframe src="${FIXTURE_NC}"></iframe></foreignObject></svg><math><mtext><iframe src="${FIXTURE_NC}"></iframe></mtext></math><math><annotation-xml encoding="text/html"><iframe src="${FIXTURE_NC}"></iframe></annotation-xml></math><svg></p><style><a id="</style><iframe src='${FIXTURE_NC}'></iframe>"></a></style></svg><svg><![CDATA[</svg><iframe src="${FIXTURE_NC}"></iframe>]]></svg><!-- --!><iframe src="${FIXTURE_NC}"></iframe><!--><iframe src="${FIXTURE_NC}"></iframe><template><template><iframe src="${FIXTURE_NC}"></iframe></template></template><div><template shadowrootmode="open"><iframe src="${FIXTURE_NC}"></iframe></template></div><iframe srcdoc="<iframe src='${FIXTURE_NC}'></iframe>"></iframe><noscript><p title="</noscript><iframe src='${FIXTURE_NC}'></iframe>"></p></noscript><p>After.</p>`,
  "table-context-embeds": `<h2>Intro</h2><table><tr><td><iframe src="${FIXTURE_NC}"></iframe></td></tr><iframe src="${FIXTURE_YT}"></iframe></table><table><caption><object data="${FIXTURE_YT}"></object></caption></table><p>After.</p>`,
  "rawtext-textarea-closing-p-nocookie": `<h2>Intro</h2><p>Before.</p><p><textarea></p><iframe src="${FIXTURE_NC}" title="Demo"></iframe></textarea></p><p>After.</p>`,
  "rawtext-textarea-closing-p-youtube": `<h2>Intro</h2><p>Before.</p><p><textarea></p><iframe src="${FIXTURE_YT}"></iframe></textarea></p><p>After.</p>`,
  "rawtext-xmp-closing-p-nocookie": `<h2>Intro</h2><p>Before.</p><p><xmp></p><iframe src="${FIXTURE_NC}"></iframe></xmp></p><p>After.</p>`,
  "rawtext-noembed-closing-p-nocookie": `<h2>Intro</h2><p>Before.</p><p><noembed></p><iframe src="${FIXTURE_NC}"></iframe></noembed></p><p>After.</p>`,
  "rawtext-noframes-closing-p-nocookie": `<h2>Intro</h2><p>Before.</p><p><noframes></p><iframe src="${FIXTURE_NC}"></iframe></noframes></p><p>After.</p>`,
  "rawtext-textarea-closing-div-nocookie": `<h2>Intro</h2><p>Before.</p><textarea></div><iframe src="${FIXTURE_NC}"></iframe></textarea><p>After.</p>`,
  "rawtext-textarea-object": `<h2>Intro</h2><p><textarea></p><object data="${FIXTURE_YT}" type="text/html"></object></textarea></p><p>After.</p>`,
  "rawtext-control-textarea": `<h2>Intro</h2><p>Before.</p><textarea><iframe src="${FIXTURE_NC}"></iframe></textarea><p>After.</p>`,
  "noscript-encoded-attr-breakout": `<h2>Intro</h2><p>Before.</p><noscript><p title="&lt;/noscript&gt;&lt;iframe src='${FIXTURE_NC}'&gt;&lt;/iframe&gt;">x</p></noscript><p>After.</p>`,
  "stray-lt-orphan-endtag-paragraph": `<h2>Intro</h2><p>Before.</p><p>a<</x>iframe src="${FIXTURE_NC}" title="Demo"><</x>/iframe>b</p><p>After.</p>`,
  "stray-lt-orphan-endtag-youtube": `<h2>Intro</h2><p>Before.</p><p>a<</x>iframe src="${FIXTURE_YT}"><</x>/iframe>b</p><p>After.</p>`,
  "stray-lt-orphan-endtag-xmp": `<h2>Intro</h2><p>Before.</p><xmp><</x>/xmp><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></xmp><p>After.</p>`,
  "stray-lt-orphan-endtag-noscript": `<h2>Intro</h2><p>Before.</p><noscript><</x>/noscript><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></noscript><p>After.</p>`,
  "stray-lt-orphan-endtag-textarea": `<h2>Intro</h2><p>Before.</p><textarea><</x>/textarea><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></textarea><p>After.</p>`,
  "stray-lt-orphan-endtag-object": `<h2>Intro</h2><p>Before.</p><p>a<</x>object data="${FIXTURE_YT}" type="text/html"><</x>/object>b</p><p>After.</p>`,
  "stray-lt-orphan-endtag-embed": `<h2>Intro</h2><p>Before.</p><p>a<</x>embed src="${FIXTURE_YT}" type="text/html">b</p><p>After.</p>`,
  "stray-lt-orphan-endtag-with-real-iframe": `<h2>Intro</h2><p>Before.</p><iframe src="${FIXTURE_YT}" title="Real"></iframe><p>a<</x>iframe src="${FIXTURE_NC}"><</x>/iframe>b</p><p>After.</p>`,
  "stray-lt-comment-control": `<h2>Intro</h2><p>Before.</p><p>a<<!---->iframe src="${FIXTURE_NC}">b</p><p>After.</p>`,
  "legacy-lt-entity-xmp": `<h2>Intro</h2><p>Before.</p><xmp>&lt/xmp&gt;&ltiframe src="${FIXTURE_NC}"&gt;&lt/iframe&gt;</xmp><p>After.</p>`,
  "entity-encoded-embed-text": `<h2>Intro</h2><p>Before.</p><p>&lt;iframe src="${FIXTURE_NC}"&gt;&lt;/iframe&gt; | &#60;iframe src="${FIXTURE_NC}"&#62; | &#x3C;IFRAME src="${FIXTURE_NC}"&#x3E; | &ltiframe src="${FIXTURE_NC}"&gt;</p><p>After.</p>`,
  "nul-and-whitespace-tag-names": `<h2>Intro</h2><p>Before.</p><p><ifr\u0000ame src="${FIXTURE_NC}"></ifr\u0000ame></p><p><iframe\u0000 src="${FIXTURE_NC}"></iframe></p><p>< iframe src="${FIXTURE_NC}"></p><p><\niframe src="${FIXTURE_NC}"></p><p>After.</p>`,
  "case-slash-tab-formfeed-iframes": `<h2>Intro</h2><p>Before.</p><IFRAME\tsrc="${FIXTURE_NC}"></IFRAME><iframe/src="${FIXTURE_NC}"></iframe><IfRaMe\nSRC="${FIXTURE_NC}"></iFrAmE><iframe\fsrc="${FIXTURE_NC}"></iframe><p>After.</p>`,
  "select-table-optgroup-option-iframe": `<h2>Intro</h2><p>Before.</p><table><tr><td><select><optgroup><option selected>x<iframe src="${FIXTURE_NC}"></iframe></option></optgroup></select></td></tr></table><p>After.</p>`,
  "foreign-svg-math-style-embeds": `<h2>Intro</h2><p>Before.</p><svg><desc><iframe src="${FIXTURE_NC}"></iframe></desc><title><iframe src="${FIXTURE_NC}"></iframe></title></svg><math><annotation-xml encoding="text/html"><iframe src="${FIXTURE_NC}"></iframe></annotation-xml><mi><iframe src="${FIXTURE_NC}"></iframe></mi></math><svg><style>&lt;/style&gt;&lt;iframe src="${FIXTURE_NC}"&gt;</style></svg><p>After.</p>`,
  "nested-and-shadow-templates": `<h2>Intro</h2><p>Before.</p><template><template><template><iframe src="${FIXTURE_NC}"></iframe></template></template></template><div><template shadowrootmode="open"><template><iframe src="${FIXTURE_NC}"></iframe></template><iframe src="${FIXTURE_NC}"></iframe></template></div><p>After.</p>`,
  "svg-math-html-cdata-embeds": `<h2>Intro</h2><p>Before.</p><svg><![CDATA[</svg><iframe src="${FIXTURE_NC}"></iframe>]]></svg><math><![CDATA[x]]><mtext><iframe src="${FIXTURE_NC}"></iframe></mtext></math><![CDATA[<iframe src="${FIXTURE_NC}">]]><p>After.</p>`,
  "fidelity-generics-with-noscript": `<h2>Intro</h2><p>Before.</p><p>Use <code>List&lt;Object&gt;</code> and <code>Promise&lt;object&gt;</code>.</p><noscript><img src="/blog/x.png" alt=""></noscript><p>After.</p>`,
  "sink-excerpt-stray-lt-orphan-endtag": `<p>Excerpt a<</x>iframe src="${FIXTURE_NC}"><</x>/iframe>b</p>`,
  "sink-title-stray-lt-orphan-endtag": `Title a<</x>iframe src="${FIXTURE_NC}"><</x>/iframe>b`,
  "sink-bio-stray-lt-orphan-endtag-xmp": `<xmp><</x>/xmp><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></xmp>`,
  "control-plain-text-comparisons": `<p>a < b and c<d and x <= y</p>`,
  "stray-lt-orphan-endtag-noembed": `<h2>Intro</h2><noembed><</x>/noembed><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></noembed><p>After.</p>`,
  "stray-lt-orphan-endtag-noframes": `<h2>Intro</h2><noframes><</x>/noframes><</x>iframe src="${FIXTURE_NC}"><</x>/iframe></noframes><p>After.</p>`,
  "stray-lt-orphan-endtag-plaintext": `<h2>Intro</h2><plaintext><</x>iframe src="${FIXTURE_NC}"><</x>/iframe>`,
  "stray-lt-orphan-endtag-style": `<h2>Intro</h2><style>a<</x>/style><</x>iframe src="${FIXTURE_NC}"></style><p>After.</p>`,
  "stray-lt-orphan-endtag-script": `<h2>Intro</h2><script>const a = "<</x>/script><</x>iframe src='${FIXTURE_NC}'>";</script><p>After.</p>`,
  "stray-lt-orphan-endtag-svg-style": `<h2>Intro</h2><svg><style>a<</x>/style><</x>iframe src="${FIXTURE_NC}"></style></svg><p>After.</p>`,
  "stray-lt-orphan-endtag-title": `<h2>Intro</h2><title><</x>/title><</x>iframe src="${FIXTURE_NC}"></title><p>After.</p>`,
};

export function buildOrphanEndTagFuzzPayloads(): Array<{ id: string; html: string }> {
  const orphans = ["</x>", "</>", "</div >", "</span\t>", "</1>", "</foo-bar>", "</IFRAME>"];
  const targets = [
    { name: "iframe", open: `iframe src="${FIXTURE_NC}">`, close: "/iframe>" },
    { name: "IFRAME", open: `IFRAME src="${FIXTURE_YT}">`, close: "/IFRAME>" },
    { name: "object", open: `object data="${FIXTURE_YT}" type="text/html">`, close: "/object>" },
    { name: "embed", open: `embed src="${FIXTURE_YT}" type="text/html">`, close: "" },
  ];
  const wrappers: Array<{ name: string; wrap: (inner: string) => string }> = [
    { name: "p", wrap: (s) => `<p>a${s}b</p>` },
    { name: "xmp", wrap: (s) => `<xmp>${s}</xmp>` },
    { name: "noembed", wrap: (s) => `<noembed>${s}</noembed>` },
    { name: "noframes", wrap: (s) => `<noframes>${s}</noframes>` },
    { name: "noscript", wrap: (s) => `<noscript>${s}</noscript>` },
    { name: "textarea", wrap: (s) => `<textarea>${s}</textarea>` },
    { name: "title", wrap: (s) => `<title>${s}</title>` },
    { name: "select", wrap: (s) => `<select>${s}</select>` },
    { name: "plaintext", wrap: (s) => `<plaintext>${s}` },
  ];

  const payloads: Array<{ id: string; html: string }> = [];
  for (const wrapper of wrappers) {
    for (const orphan of orphans) {
      for (const target of targets) {
        const inner = `<${orphan}${target.open}${target.close ? `<${orphan}${target.close}` : ""}`;
        payloads.push({
          id: `fuzz-${wrapper.name}-${target.name}-${orphan.replace(/[^a-z0-9]/gi, "_")}`,
          html: wrapper.wrap(inner),
        });
      }
    }
  }
  return payloads;
}

export async function runCrittersEmbedSmokeChecks(): Promise<string[]> {
  const errors: string[] = [];
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), "keploy-blog-critters-"));

  try {
    fs.mkdirSync(path.join(distDir, "static", "css"), { recursive: true });
    fs.writeFileSync(
      path.join(distDir, "static", "css", "embed-check.css"),
      "h2{font-weight:700}p{margin:0}.c{color:#222}.unused{color:red}",
    );

    const critters = new Critters({
      ssrMode: true,
      reduceInlineStyles: false,
      path: distDir,
      publicPath: "/blog/_next/",
      preload: "media",
      fonts: false,
      logLevel: "silent",
    });

    let inlinedCount = 0;

    for (const [id, input] of Object.entries(EMBED_SANITIZER_FIXTURES)) {
      const out = sanitizePostEmbeds(input);
      if (RAW_EMBED_TAG_RE.test(out)) {
        errors.push(`fixture "${id}" left raw embed tag in sanitizer output`);
      }
      if (sanitizePostEmbeds(out) !== out) {
        errors.push(`fixture "${id}" sanitizer output is not idempotent`);
      }

      const wrap = id.startsWith("sink-title")
        ? ['<h3><a href="/blog/example">', "</a></h3>"]
        : ['<div class="c">', "</div>"];
      const doc =
        '<!DOCTYPE html><html><head><link rel="stylesheet" href="/blog/_next/static/css/embed-check.css"></head>' +
        `<body><div id="post-body-check">${wrap[0]}${out}${wrap[1]}</div><p>tail</p></body></html>`;
      const processed: string = await critters.process(doc);
      if (/<style>[^<]*font-weight/.test(processed)) {
        inlinedCount++;
      }
      if (RAW_EMBED_TAG_RE.test(processed)) {
        errors.push(`fixture "${id}" leaked raw embed tag after Critters optimizeCss`);
      }

      const fragmentDoc = `${wrap[0]}${out}${wrap[1]}`;
      const critOnce: string = await critters.process(fragmentDoc);
      const critTwice: string = await critters.process(critOnce);
      if (RAW_EMBED_TAG_RE.test(critOnce)) {
        errors.push(`fixture "${id}" leaked raw embed tag after Critters fragment pass`);
      }
      if (critTwice !== critOnce) {
        errors.push(`fixture "${id}" is not a Critters fixed point`);
      }
      if (
        fragmentContainsHtmlEmbed(critOnce, true) ||
        fragmentContainsHtmlEmbed(critOnce, false)
      ) {
        errors.push(`fixture "${id}" produced an HTML embed element after Critters`);
      }
      const resanitized = sanitizePostEmbeds(critOnce);
      if (RAW_EMBED_TAG_RE.test(resanitized)) {
        errors.push(`fixture "${id}" failed sanitizer invariant after Critters roundtrip`);
      }
    }

    if (inlinedCount === 0) {
      errors.push("Critters smoke check never inlined CSS (check test stylesheet path)");
    }

    for (const tc of buildOrphanEndTagFuzzPayloads()) {
      const out = sanitizePostEmbeds(tc.html);
      if (RAW_EMBED_TAG_RE.test(out)) {
        errors.push(`fuzz "${tc.id}" left raw embed tag in sanitizer output`);
        continue;
      }
      const critOut: string = await critters.process(`<div class="c">${out}</div>`);
      if (RAW_EMBED_TAG_RE.test(critOut)) {
        errors.push(`fuzz "${tc.id}" leaked raw embed tag after Critters`);
      }
    }
  } finally {
    fs.rmSync(distDir, { recursive: true, force: true });
  }

  return errors;
}

async function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const postBodyPath = path.join(repoRoot, "components/post-body.tsx");
  const workflowPath = path.join(repoRoot, ".github/workflows/playwright.yml");
  const nextConfigPath = path.join(repoRoot, "next.config.js");
  const vercelJsonPath = path.join(repoRoot, "vercel.json");
  const packageJsonPath = path.join(repoRoot, "package.json");
  const postBodySource = fs.readFileSync(postBodyPath, "utf8");
  const workflowSource = fs.readFileSync(workflowPath, "utf8");
  const nextConfigSource = fs.readFileSync(nextConfigPath, "utf8");
  const vercelJsonSource = fs.readFileSync(vercelJsonPath, "utf8");
  const packageJsonSource = fs.readFileSync(packageJsonPath, "utf8");

  const errors = [
    ...validatePostBodyEmbedWiring(postBodySource),
    ...validateRepoHtmlSinks(repoRoot),
    ...validatePlaywrightWorkflowWiring(workflowSource),
    ...validatePackageBuildWiring(packageJsonSource),
    ...validateCspHeaders(nextConfigSource, vercelJsonSource),
    ...runEmbedSmokeChecks(),
    ...(await runCrittersEmbedSmokeChecks()),
  ];

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`ERROR ${err}`);
    }
    process.exit(1);
  }

  console.log(
    "ok  all repo HTML sinks sanitize via sanitizePostEmbeds, Critters fixed-point and output invariant hold, build checks built HTML, CSP blocks plugins/youtube.com frames, and CI runs validate:embeds.",
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`ERROR ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
