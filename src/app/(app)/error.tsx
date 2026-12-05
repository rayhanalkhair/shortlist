"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";

/** A page that could not load, with the way to try again. */
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("common");
  const router = useRouter();
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{t("failedTitle")}</h1>
      <p className="text-muted-foreground">{t("failedBody")}</p>
      <Button
        onClick={() => {
          // Fetch the server data again, not only re-render what failed.
          startTransition(() => {
            router.refresh();
            reset();
          });
        }}
      >
        {t("retry")}
      </Button>
    </div>
  );
}
