import type { z } from "zod";
import { fail, type AppError, type Result } from "@/lib/result";

export interface SessionLike {
  user: { id: string; email: string };
}

export interface OwnerCtx {
  ownerId: string;
  email: string;
}

interface Options {
  /** Resolves the current session from the request (cookies); null when signed out. */
  getSession: () => Promise<SessionLike | null>;
  /** Read lazily so importing this module never needs env. */
  getOwnerEmail: () => string;
}

const normalise = (email: string) => email.trim().toLowerCase();

const NO_STORE = { "cache-control": "no-store" } as const;

/**
 * The real owner check (D1: single owner). The `proxy.ts` redirect is only for UX; every Server
 * Action and route handler goes through one of these.
 *
 * Order matters: the session is checked BEFORE input is validated, so a signed-out caller cannot
 * learn anything about an action's shape from its validation errors.
 */
export function createOwnerGuard({ getSession, getOwnerEmail }: Options) {
  async function requireOwner(): Promise<Result<OwnerCtx>> {
    const session = await getSession();
    if (!session) return fail("unauthorized", "Sign in to continue.");
    const ownerEmail = normalise(getOwnerEmail());
    const email = normalise(session.user.email);
    // An empty configured owner email must never match anyone.
    if (ownerEmail === "" || email !== ownerEmail) {
      return fail("forbidden", "This account is not allowed to do that.");
    }
    return { ok: true, data: { ownerId: session.user.id, email } };
  }

  /** Build every Server Action with this: owner check, then Zod parse, then the service call. */
  function ownerAction<S extends z.ZodType, T>(
    schema: S,
    handler: (owner: OwnerCtx, input: z.output<S>) => Promise<Result<T>>,
  ): (input: unknown) => Promise<Result<T>> {
    return async (input) => {
      const owner = await requireOwner();
      if (!owner.ok) return owner;
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        return fail("validation", parsed.error.issues[0]?.message ?? "Invalid input.");
      }
      return handler(owner.data, parsed.data);
    };
  }

  /** Wraps a route handler: 401 with no session, 403 for a non-owner, never cached. */
  function withOwner<C = unknown>(
    handler: (req: Request, owner: OwnerCtx, routeCtx: C) => Promise<Response>,
  ): (req: Request, routeCtx?: C) => Promise<Response> {
    return async (req, routeCtx) => {
      const owner = await requireOwner();
      if (!owner.ok) return errorResponse(owner.error);
      return handler(req, owner.data, routeCtx as C);
    };
  }

  return { requireOwner, ownerAction, withOwner };
}

function errorResponse(error: AppError): Response {
  const status = error.code === "unauthorized" ? 401 : 403;
  return Response.json({ error }, { status, headers: NO_STORE });
}
