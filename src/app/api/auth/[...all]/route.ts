import { getAuth } from "@/lib/auth";

// Better Auth's own endpoints. Public by design: sign-up is disabled, the user table only accepts
// the owner's email, and sign-in is rate limited in the database. Allowlisted in test/auth/sweep.ts.
export function GET(request: Request) {
  return getAuth().handler(request);
}

export function POST(request: Request) {
  return getAuth().handler(request);
}
