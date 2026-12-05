"use client";

import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { changeJobStatus, submitJob } from "@/features/jobs/actions";
import type { JobStatus } from "@/features/jobs/status";
import { useRunner } from "@/features/profile/ui/use-runner";

/** The only two things that change a job from the apply kit. The app never submits anything. */
export function ApplyActions({
  jobId,
  status,
  appliedOn,
}: {
  jobId: string;
  status: JobStatus;
  appliedOn: string | null;
}) {
  const t = useTranslations("apply");
  const tJobs = useTranslations("jobs");
  const { run, pending, error } = useRunner();
  const state = useRef<HTMLParagraphElement>(null);
  const open = status === "saved" || status === "applying";

  const press = (action: () => ReturnType<typeof submitJob>) => {
    if (pending) return;
    // The pressed button goes away, so focus moves to the line that says what happened.
    run(action, () => state.current?.focus());
  };

  return (
    <section aria-labelledby="apply-status" className="flex flex-col items-start gap-3">
      <h2 id="apply-status" className="text-xl font-semibold tracking-tight">
        {t("statusTitle")}
      </h2>
      <p ref={state} tabIndex={-1} role="status">
        {status === "applied" && appliedOn
          ? tJobs("appliedOn", { date: appliedOn })
          : t(`state.${status}`)}
      </p>
      {open ? (
        <div className="flex flex-wrap gap-2">
          {status === "saved" ? (
            <Button
              className="max-sm:h-11"
              aria-disabled={pending}
              onClick={() => {
                press(() => changeJobStatus({ id: jobId, status: "applying" }));
              }}
            >
              {t("start")}
            </Button>
          ) : null}
          <Button
            variant={status === "applying" ? "default" : "outline"}
            className="max-sm:h-11"
            aria-disabled={pending}
            onClick={() => {
              press(() => submitJob({ id: jobId }));
            }}
          >
            <Send aria-hidden />
            {t("submitted")}
          </Button>
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">{t("yours")}</p>
      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
    </section>
  );
}
