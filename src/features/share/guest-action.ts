import type { z } from "zod";
import { fail, type Result } from "@/lib/result";

/**
 * The wrapper for the one Server Action a visitor with no account may call. It checks the shape of
 * the input and nothing else: the handler must authorise by the share token and limit itself.
 * test/auth/sweep.ts allows it only for the actions listed in PUBLIC_ACTIONS.
 */
export function guestAction<S extends z.ZodType, T>(
  schema: S,
  handler: (input: z.output<S>) => Promise<Result<T>>,
): (raw: unknown) => Promise<Result<T>> {
  return async (raw) => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return fail("validation", parsed.error.issues[0]?.message ?? "Invalid input.");
    }
    return handler(parsed.data);
  };
}
