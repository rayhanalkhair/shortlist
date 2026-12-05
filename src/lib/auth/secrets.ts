import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/**
 * Compare a presented secret with the expected one in constant time. Both are hashed first, so the
 * length leaks nothing. A missing or empty value never matches, so an unset secret fails closed.
 */
export function safeEqual(
  presented: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!presented || !expected) return false;
  return timingSafeEqual(digest(presented), digest(expected));
}
