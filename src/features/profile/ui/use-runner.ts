"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { Result } from "@/lib/result";

/**
 * Runs a Server Action and turns its Result into UI state: a pending flag, an error message to show
 * (the action's own message, or a generic one if it threw), and a refresh of the server data on success.
 * A signed-out result sends the user to the sign-in page.
 */
export function useRunner() {
  const router = useRouter();
  const t = useTranslations("profile.error");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run<T>(action: () => Promise<Result<T>>, onSuccess?: (data: T) => void) {
    startTransition(async () => {
      setError(null);
      try {
        const result = await action();
        if (!result.ok) {
          if (result.error.code === "unauthorized") {
            router.replace("/sign-in");
            return;
          }
          setError(result.error.message);
          return;
        }
        onSuccess?.(result.data);
        router.refresh();
      } catch {
        setError(t("generic"));
      }
    });
  }

  return { run, pending, error, setError };
}
