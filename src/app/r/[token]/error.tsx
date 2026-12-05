"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/features/share/ui/view/brand";

/** What a reviewer sees when the page fails. It says nothing about why. */
export default function ReviewerError({ reset }: { reset: () => void }) {
  const t = useTranslations("reviewer");
  const router = useRouter();

  // The data is read on the server, so it is asked for again, not only drawn again.
  const retry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <div className="flex min-h-svh flex-col">
      <Brand />
      <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-3 px-5 py-10 text-center">
        <h1 className="text-xl font-semibold tracking-tight">{t("errorHeading")}</h1>
        <p className="text-muted-foreground">{t("errorBody")}</p>
        <Button className="max-sm:h-11" onClick={retry}>
          {t("retry")}
        </Button>
      </main>
    </div>
  );
}
