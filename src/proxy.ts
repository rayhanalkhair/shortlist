import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirect only: it checks that a session cookie exists, not that it is valid or that
 * the user is the owner. The real check is `requireOwner` inside every action, route and page.
 * `/api` is excluded: routes answer 401/403 themselves instead of redirecting.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  return NextResponse.next();
}

// Each exclusion ends at a path-segment boundary, so `/apiary` or `/sign-in-help` is still redirected
// (test/auth/proxy.test.ts).
export const config = {
  matcher: [
    "/((?!api(?:/|$)|sign-in(?:/|$)|capture(?:/|$)|r(?:/|$)|_next/static(?:/|$)|_next/image(?:/|$)|favicon\\.ico$).*)",
  ],
};
