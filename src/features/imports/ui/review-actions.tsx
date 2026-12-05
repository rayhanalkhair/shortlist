"use client";

import { Check, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";
import { applyReviewedImport, discardReviewedImport } from "../actions";

/** Apply (only when there is something to apply) or discard, which asks first. */
export function ReviewActions({ importId, canApply }: { importId: string; canApply: boolean }) {
  const t = useTranslations("import");
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<Result<unknown>>, then: () => void) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          then();
          return;
        }
        if (result.error.code === "unauthorized") {
          router.replace("/sign-in");
          return;
        }
        // Applied, discarded or replaced elsewhere: this screen is stale, so leave it.
        if (result.error.code === "not_found") {
          router.replace("/profile/import?gone=1");
          router.refresh();
          return;
        }
        setError(result.error.message);
      } catch {
        setError(tErr("generic"));
      }
      setConfirming(false);
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      {canApply ? (
        <Button
          disabled={pending}
          aria-busy={pending}
          onClick={() => {
            run(
              () => applyReviewedImport({ id: importId }),
              () => {
                router.push("/profile");
                router.refresh();
              },
            );
          }}
        >
          <Check aria-hidden />
          {pending ? t("applying") : t("apply")}
        </Button>
      ) : null}
      <Button
        variant="destructive"
        disabled={pending}
        onClick={() => {
          setConfirming(true);
        }}
      >
        <Trash2 aria-hidden />
        {t("discard")}
      </Button>
      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("discardBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("keep")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive-solid"
              disabled={pending}
              onClick={() => {
                run(
                  () => discardReviewedImport({ id: importId }),
                  () => {
                    router.replace("/profile/import?discarded=1");
                    router.refresh();
                  },
                );
              }}
            >
              <Trash2 aria-hidden />
              {t("discardYes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
