import ts from "typescript";

/**
 * Static auth sweep. Parses source with the TypeScript compiler API and reports every Server Action
 * that is not built with `ownerAction` and every route handler that is not wrapped in `withOwner`
 * (public routes are an explicit allowlist, each naming its own protection).
 *
 * Scope: Server Actions, route handlers and pages (Server Components, see `checkPageSources`).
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
export type Mechanism = "none" | "better-auth" | "hmac" | "cron-secret" | "share-token";

export interface PublicRoute {
  verbs: readonly string[];
  mechanism: Mechanism;
  why: string;
}

export const PUBLIC_ROUTES: Record<string, PublicRoute> = {
  "/api/cron/intake": {
    verbs: ["GET"],
    mechanism: "cron-secret",
    why: "bearer CRON_SECRET compared in constant time; refuses all while unset",
  },
  "/api/health": { verbs: ["GET"], mechanism: "none", why: "returns { ok: true } only" },
  "/api/auth/[...all]": {
    verbs: ["GET", "POST"],
    mechanism: "better-auth",
    why: "sign-up disabled, rate limit stored in the database",
  },
};

/** Mechanisms that check a secret: the route must take its comparison from this module. */
const SECRET_MECHANISMS: readonly Mechanism[] = ["hmac", "cron-secret", "share-token"];
const SECRETS_MODULE = "@/lib/auth/secrets";

/**
 * Server Actions a visitor with no account may call: file → export name → why. Each must be built
 * with `guestAction` imported from its module, and the file may export nothing else unlisted.
 */
export const PUBLIC_ACTIONS: Record<string, Record<string, string>> = {
  "src/features/share/actions.ts": {
    submitGuestReview: "the share token authorises it; rate limit and caps are per link",
  },
};
const GUEST_MODULE = "@/features/share/guest-action";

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
function importsFromGuard(
  sf: ts.SourceFile,
  guardName: string,
  from: string = GUARD_MODULE,
): boolean {
  return sf.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === from &&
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

  const publicNames = PUBLIC_ACTIONS[file.replace(/\\/g, "/")] ?? {};
  let wrapped = 0;
  let guests = 0;
  for (const s of sf.statements) {
    if (ts.isVariableStatement(s) && hasExport(s)) {
      for (const d of s.declarationList.declarations) {
        const names = boundNames(d.name).join(", ");
        if (isCallTo(d.initializer, "ownerAction")) wrapped += 1;
        else if (Object.hasOwn(publicNames, names) && isCallTo(d.initializer, "guestAction")) {
          guests += 1;
        } else add(names, "exported without ownerAction");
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
  if (guests > 0 && !importsFromGuard(sf, "guestAction", GUEST_MODULE)) {
    add("guestAction", `must be imported from ${GUEST_MODULE}`);
  }
  return findings;
}

/**
 * Pages outside the `(app)` group that may render without a session, and why. Everything else
 * under src/app must be owner-checked (see `checkPageSources`).
 */
export const PUBLIC_PAGES: Record<string, string> = {
  "/": "redirects into the app and reads no data",
  "/sign-in": "the sign-in form; reads no data",
  "/capture":
    "shows only what the visitor's own browser sent; reads no data; saving is an ownerAction",
  "/r/[token]":
    "share token: reads only the frozen version the link names, through features/share; one 404 otherwise",
};

const isPageFile = (p: string) => /^src\/app\/(?:.*\/)?page\.[jt]sx?$/.test(p);
/** Files that render server-side inside the group, besides pages. */
const isSegmentFile = (p: string) =>
  /^src\/app\/\(app\)\/(?:.*\/)?(?:layout|default|template)\.[jt]sx?$/.test(p);
/** Metadata route files answer requests but are not named route.ts, so no other rule sees them. */
const isMetadataRoute = (p: string) =>
  /^src\/app\/(?:.*\/)?(?:icon|apple-icon|opengraph-image|twitter-image|sitemap|robots|manifest)\d?\.[jt]sx?$/.test(
    p,
  );
const APP_GROUP = "src/app/(app)/";

export function pagePathOf(file: string): string {
  const parts = file
    .replace(/\\/g, "/")
    .replace(/^src\/app\/?/, "")
    .replace(/\/?page\.[jt]sx?$/, "")
    .split("/")
    .filter((seg) => seg !== "" && !/^\(.*\)$/.test(seg));
  return "/" + parts.join("/");
}

/**
 * True when the source does `const x = await requireOwner()` with `requireOwner` imported from the
 * guard module, and reads `x.ok` somewhere (so the result is actually used, not discarded).
 */
function guardsOwner(source: string): boolean {
  const sf = parse("page.tsx", source);
  if (!importsFromGuard(sf, "requireOwner")) return false;
  const bound = new Set<string>();
  const checked = new Set<string>();
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isAwaitExpression(node.initializer) &&
      isCallTo(node.initializer.expression, "requireOwner")
    ) {
      bound.add(node.name.text);
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "ok" &&
      ts.isIdentifier(node.expression)
    ) {
      checked.add(node.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...bound].some((name) => checked.has(name));
}

/**
 * Pages (Server Components). Every page, layout, default and template under `src/app/(app)` must call
 * `requireOwner()` and use its result; a guarding layout above does not count, because layouts do not
 * re-render on client navigation. Pages outside the group must be on `PUBLIC_PAGES`, and metadata
 * route files are refused until one is needed and reviewed.
 */
export function checkPageSources(files: { path: string; source: string }[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = file.path.replace(/\\/g, "/");
    const add = (reason: string) => findings.push({ file: path, name: "page", reason });
    if (isMetadataRoute(path)) {
      add("metadata route files serve requests without an owner check and are not allowed");
      continue;
    }
    const inGroup = path.startsWith(APP_GROUP);
    if (!inGroup) {
      if (isPageFile(path) && !(pagePathOf(path) in PUBLIC_PAGES)) {
        add("page outside the (app) group is not on the public-page allowlist");
      }
      continue;
    }
    if (!isPageFile(path) && !isSegmentFile(path)) continue;
    if (hasModuleUseClient(parse(path, file.source))) {
      add('cannot be a "use client" component; it must call requireOwner on the server');
    } else if (!guardsOwner(file.source)) {
      add("does not call requireOwner (imported from the guard module, result checked)");
    }
  }
  return findings;
}

function hasModuleUseClient(sf: ts.SourceFile): boolean {
  for (const statement of sf.statements) {
    if (
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression) &&
      statement.expression.text === "use client"
    ) {
      return true;
    }
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
  }
  return false;
}

/** True when a function imported from the secrets module is actually called. */
function usesSecretCheck(sf: ts.SourceFile): boolean {
  const imported = new Set<string>();
  for (const s of sf.statements) {
    const bindings = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : undefined;
    if (
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === SECRETS_MODULE &&
      bindings &&
      ts.isNamedImports(bindings)
    ) {
      for (const e of bindings.elements) if (!e.isTypeOnly) imported.add(e.name.text);
    }
  }
  let called = false;
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      imported.has(node.expression.text)
    ) {
      called = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return called;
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

export function checkRouteSource(
  file: string,
  source: string,
  allowlist: Record<string, PublicRoute> = PUBLIC_ROUTES,
): Finding[] {
  const normalised = file.replace(/\\/g, "/");
  if (!/^src\/app\/(?:.*\/)?route\.[jt]sx?$/.test(normalised)) return [];

  const publicEntry = allowlist[routePathOf(normalised)];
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
  if (publicEntry && SECRET_MECHANISMS.includes(publicEntry.mechanism)) {
    if (!usesSecretCheck(sf)) {
      add(
        publicEntry.mechanism,
        `the route must call a check imported from ${SECRETS_MODULE} for this mechanism`,
      );
    }
  }
  if (wrapped > 0 && !importsFromGuard(sf, "withOwner")) {
    add("withOwner", `must be imported from ${GUARD_MODULE}`);
  }
  return findings;
}
