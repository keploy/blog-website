/**
 * validate-post-embeds.ts
 *
 * Static AST + smoke guard ensuring WordPress post HTML rendered through
 * components/post-body.tsx is always routed through sanitizePostEmbeds()
 * before dangerouslySetInnerHTML so raw YouTube or other third-party <iframe>
 * tags can never render ungated on page load, and verifying CI runs this guard.
 *
 * USAGE:
 *   npm run validate:embeds
 */

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { parseFragment } from "parse5";
import { sanitizePostEmbeds } from "../lib/sanitize-post-embeds";

const HTML_NS = "http://www.w3.org/1999/xhtml";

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
  const inner = unwrapParens(expr);
  if (ts.isIdentifier(inner) && inner.text === "beforeAndBlock") {
    return true;
  }
  if (
    ts.isCallExpression(inner) &&
    ts.isIdentifier(inner.expression) &&
    inner.expression.text === "injectInline" &&
    inner.arguments.length === 1 &&
    ts.isIdentifier(inner.arguments[0]) &&
    inner.arguments[0].text === "html"
  ) {
    return true;
  }
  if (sanitizeLocalName && isCallToIdentifier(inner, sanitizeLocalName)) {
    return true;
  }
  return false;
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

  // 3. Walk PostBody AST: locate replacedContent = useMemo(...), check shadowing,
  //    dangerouslySetInnerHTML JSX attributes, mountYouTubeEmbed calls, and selectors.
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
          `components/post-body.tsx locally shadows imported "${id}" inside PostBody`,
        );
      }
    }
  };

  const visit = (node: ts.Node) => {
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
        `components/post-body.tsx locally shadows imported "${node.name.text}" inside PostBody`,
      );
    }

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
              `unexpected dangerouslySetInnerHTML expression "${prop.initializer.getText(sf)}" — route raw HTML through replacedContent + sanitizePostEmbeds`,
            );
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(postBodyFunc);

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
        isAssignmentOperatorKind(stmt.expression.operatorToken.kind) &&
        ts.isIdentifier(stmt.expression.left)
      ) {
        walkNestedFlow(stmt.expression.right);
        const target = stmt.expression.left.text;
        if (
          stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          isCallToIdentifier(stmt.expression.right, sanitizeLocalName)
        ) {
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

function fragmentContainsHtmlIframe(html: string, scriptingEnabled: boolean): boolean {
  const frag = parseFragment(html, { scriptingEnabled });
  let found = false;
  const walk = (node: any) => {
    if (found || !node) return;
    if (node.tagName === "iframe" && node.namespaceURI === HTML_NS) {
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
  ];

  for (const sample of samples) {
    const out = sanitizePostEmbeds(sample);
    if (
      fragmentContainsHtmlIframe(out, true) ||
      fragmentContainsHtmlIframe(out, false)
    ) {
      errors.push(`sanitizePostEmbeds left a raw <iframe> for sample: ${sample}`);
    }
    if (sanitizePostEmbeds(out) !== out) {
      errors.push(`sanitizePostEmbeds is not idempotent for sample: ${sample}`);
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
