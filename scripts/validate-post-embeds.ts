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
import path from "node:path";
import ts from "typescript";
import { defaultTreeAdapter, html as parse5Html, parseFragment } from "parse5";
import { sanitizePostEmbeds } from "../lib/sanitize-post-embeds";

const HTML_NS = parse5Html.NS.HTML;
const EMBED_TAG_NAMES = new Set(["iframe", "object", "embed"]);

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
  const deepMxssChain =
    '<iframe src="https://example.org/layer"></iframe><form><math><mtext></form><form><mglyph><style></math>'.repeat(
      14,
    ) + '<iframe src="https://www.youtube.com/embed/PUgwmeYPKR4"></iframe>';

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
    deepMxssChain,
  ];

  for (const sample of samples) {
    const out = sanitizePostEmbeds(sample);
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

function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const postBodyPath = path.join(repoRoot, "components/post-body.tsx");
  const workflowPath = path.join(repoRoot, ".github/workflows/playwright.yml");
  const nextConfigPath = path.join(repoRoot, "next.config.js");
  const vercelJsonPath = path.join(repoRoot, "vercel.json");
  const postBodySource = fs.readFileSync(postBodyPath, "utf8");
  const workflowSource = fs.readFileSync(workflowPath, "utf8");
  const nextConfigSource = fs.readFileSync(nextConfigPath, "utf8");
  const vercelJsonSource = fs.readFileSync(vercelJsonPath, "utf8");

  const errors = [
    ...validatePostBodyEmbedWiring(postBodySource),
    ...validatePlaywrightWorkflowWiring(workflowSource),
    ...validateCspHeaders(nextConfigSource, vercelJsonSource),
    ...runEmbedSmokeChecks(),
  ];

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`ERROR ${err}`);
    }
    process.exit(1);
  }

  console.log(
    "ok  components/post-body.tsx sanitizes every dangerouslySetInnerHTML sink via sanitizePostEmbeds, CSP blocks plugins/youtube.com frames, and CI runs validate:embeds.",
  );
}

if (require.main === module) {
  main();
}
