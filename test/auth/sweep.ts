import ts from "typescript";

/**
 * Static auth sweep. Parses source with the TypeScript compiler API and reports every Server Action
 * that is not built with `ownerAction` and every route handler that is not wrapped in `withOwner`
 * (public routes are an explicit allowlist, each naming its own protection).
 *
 * Scope: Server Actions and route handlers. Pages (Server Components) are added in phase 2 and
 * must get their own rule when they exist.
 */

export interface Finding {
  file: string;
  name: string;
  reason: string;
}

/**
 * Route path → the verbs that may be public and what protects them. A route not listed here must
 * use `withOwner`; a verb not listed for a listed route must too.
 */
export const PUBLIC_ROUTES: Record<string, { verbs: readonly string[]; mechanism: string }> = {
  "/api/health": { verbs: ["GET"], mechanism: "none: returns { ok: true } only" },
  "/api/auth/[...all]": {
    verbs: ["GET", "POST"],
    mechanism: "Better Auth: sign-up disabled, rate limit stored in the database",
  },
};

const GUARD_MODULE = "@/lib/auth/guard";
const HTTP_VERBS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

const parse = (file: string, source: string) =>
  ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const hasExport = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

const hasDefault = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

function isUseServer(statement: ts.Statement): boolean {
  return (
    ts.isExpressionStatement(statement) &&
    ts.isStringLiteral(statement.expression) &&
    statement.expression.text === "use server"
  );
}

function hasModuleUseServer(sf: ts.SourceFile): boolean {
  for (const statement of sf.statements) {
    if (isUseServer(statement)) return true;
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
  }
  return false;
}

/** True when `guardName` is imported by that exact name from the guard module (no alias). */
function importsFromGuard(sf: ts.SourceFile, guardName: string): boolean {
  return sf.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === GUARD_MODULE &&
      s.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(s.importClause.namedBindings) &&
      s.importClause.namedBindings.elements.some(
        (e) => e.name.text === guardName && e.propertyName === undefined && !e.isTypeOnly,
      ),
  );
}

const isCallTo = (expr: ts.Expression | undefined, fn: string) =>
  expr !== undefined &&
  ts.isCallExpression(expr) &&
  ts.isIdentifier(expr.expression) &&
  expr.expression.text === fn;

function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((el) => (ts.isOmittedExpression(el) ? [] : boundNames(el.name)));
}

export function checkActionSource(file: string, source: string): Finding[] {
  const sf = parse(file, source);
  const findings: Finding[] = [];
  const add = (name: string, reason: string) => findings.push({ file, name, reason });

  // Inline "use server" inside any function body (not the module-level directive).
  const visit = (node: ts.Node) => {
    if (ts.isBlock(node) && ts.isFunctionLike(node.parent) && node.statements.some(isUseServer)) {
      add("(inline)", 'inline "use server" actions are not allowed; use an actions file');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (!hasModuleUseServer(sf)) return findings;

  let wrapped = 0;
  for (const s of sf.statements) {
    if (ts.isVariableStatement(s) && hasExport(s)) {
      for (const d of s.declarationList.declarations) {
        const names = boundNames(d.name).join(", ");
        if (isCallTo(d.initializer, "ownerAction")) wrapped += 1;
        else add(names, "exported without ownerAction");
      }
    } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && hasExport(s)) {
      add(s.name?.text ?? "default", "exported function or class is not built with ownerAction");
    } else if (ts.isEnumDeclaration(s) && hasExport(s)) {
      add(s.name.text, "exported enum in a use-server file");
    } else if (ts.isExportAssignment(s) || (hasDefault(s) && hasExport(s))) {
      add("default", "default export is not built with ownerAction");
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly) {
      add("(re-export)", "re-exports in a use-server file cannot be verified");
    }
  }
  if (wrapped > 0 && !importsFromGuard(sf, "ownerAction")) {
    add("ownerAction", `must be imported from ${GUARD_MODULE}`);
  }
  return findings;
}

export function routePathOf(file: string): string {
  const parts = file
    .replace(/\\/g, "/")
    .replace(/^src\/app\/?/, "")
    .replace(/\/?route\.[jt]sx?$/, "")
    .split("/")
    .filter((seg) => seg !== "" && !/^\(.*\)$/.test(seg));
  return "/" + parts.join("/");
}

export function checkRouteSource(file: string, source: string): Finding[] {
  const normalised = file.replace(/\\/g, "/");
  if (!/^src\/app\/(?:.*\/)?route\.[jt]sx?$/.test(normalised)) return [];

  const publicEntry = PUBLIC_ROUTES[routePathOf(normalised)];
  const allowlisted = publicEntry !== undefined;
  const mayBePublic = (verb: string) => publicEntry?.verbs.includes(verb) === true;
  const sf = parse(file, source);
  const findings: Finding[] = [];
  const add = (name: string, reason: string) => findings.push({ file, name, reason });
  let wrapped = 0;

  for (const s of sf.statements) {
    if (ts.isVariableStatement(s) && hasExport(s)) {
      for (const d of s.declarationList.declarations) {
        for (const name of boundNames(d.name).filter((n) => HTTP_VERBS.has(n))) {
          if (isCallTo(d.initializer, "withOwner")) wrapped += 1;
          else if (!mayBePublic(name))
            add(name, "route handler is not wrapped in withOwner and not allowlisted");
        }
      }
    } else if (
      ts.isFunctionDeclaration(s) &&
      hasExport(s) &&
      s.name &&
      HTTP_VERBS.has(s.name.text)
    ) {
      if (!mayBePublic(s.name.text))
        add(s.name.text, "route handler is not wrapped in withOwner and not allowlisted");
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly && !allowlisted) {
      add(
        "(re-export)",
        "re-exports in a route file cannot be verified and the route is not allowlisted",
      );
    }
  }
  if (wrapped > 0 && !importsFromGuard(sf, "withOwner")) {
    add("withOwner", `must be imported from ${GUARD_MODULE}`);
  }
  return findings;
}
