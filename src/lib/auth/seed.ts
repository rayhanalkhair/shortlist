import { MIN_PASSWORD_LENGTH, type Auth } from "./server";

export interface SeedInput {
  email: string;
  password: string;
  name: string;
}

/**
 * Creates the one owner account with a hashed credential, going around the disabled sign-up flow by
 * using Better Auth's internal adapter. Idempotent: if the owner exists, nothing changes (it never
 * overwrites a password). The user table itself refuses any email but the configured owner's.
 */
export async function seedOwner(
  auth: Pick<Auth, "$context">,
  { email, password, name }: SeedInput,
): Promise<{ created: boolean }> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${String(MIN_PASSWORD_LENGTH)} characters.`);
  }
  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) return { created: false };

  const created = await ctx.internalAdapter.createUser(
    { email, name, emailVerified: true },
    { method: "email-password" },
  );
  try {
    await ctx.internalAdapter.linkAccount({
      userId: created.id,
      providerId: "credential",
      accountId: created.id,
      password: await ctx.password.hash(password),
    });
  } catch (error) {
    // Never leave an owner row without a way to sign in.
    await ctx.internalAdapter.deleteUser(created.id);
    throw error;
  }
  return { created: true };
}
