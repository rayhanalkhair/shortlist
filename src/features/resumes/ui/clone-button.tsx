"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRunner } from "@/features/profile/ui/use-runner";
import { cloneResume } from "../actions";

export function CloneButton({ id }: { id: string }) {
  const t = useTranslations("resumes");
  const router = useRouter();
  const { run, pending, error } = useRunner();

  return (
    <>
      <Button
        variant="outline"
        aria-disabled={pending}
        aria-busy={pending}
        onClick={() => {
          if (pending) return;
          run(
            () => cloneResume({ id }),
            (copy) => {
              router.push(`/resumes/${copy.id}`);
            },
          );
        }}
      >
        {pending ? t("cloning") : t("clone")}
      </Button>
      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
    </>
  );
}
