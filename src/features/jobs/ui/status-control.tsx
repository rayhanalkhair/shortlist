"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRunner } from "@/features/profile/ui/use-runner";
import { changeJobStatus } from "../actions";
import { JOB_STATUSES, type JobStatus } from "../status";

export function StatusControl({
  jobId,
  status,
  appliedOn,
}: {
  jobId: string;
  status: JobStatus;
  appliedOn: string | null;
}) {
  const t = useTranslations("jobs");
  const { run, pending, error } = useRunner();

  return (
    <div className="bg-muted flex flex-col gap-2.5 rounded-xl p-3.5">
      <h2 id="status-title" className="text-[13px] font-semibold">
        {t("statusTitle")}
      </h2>
      <div role="group" aria-labelledby="status-title" className="grid grid-cols-2 gap-1.5">
        {JOB_STATUSES.filter(
          // Applying follows saved; it is not offered as a way back from later statuses.
          (value) => value !== "applying" || status === "saved" || status === "applying",
        ).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={value === status ? "default" : "outline"}
            aria-pressed={value === status}
            // aria-disabled, not disabled: the pressed button must keep focus while saving.
            aria-disabled={pending}
            onClick={() => {
              if (pending || value === status) return;
              run(() => changeJobStatus({ id: jobId, status: value }));
            }}
          >
            {value === status ? <Check aria-hidden /> : null}
            {t(`status.${value}`)}
          </Button>
        ))}
      </div>
      <p role="status" className="text-muted-foreground text-xs">
        {appliedOn ? t("appliedOn", { date: appliedOn }) : ""}
      </p>
      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}
    </div>
  );
}
