import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getLatestFit } from "@/features/fit/service";
import { getJob } from "@/features/jobs/service";
import { JobHeader } from "@/features/jobs/ui/job-header";
import { JobTabs } from "@/features/jobs/ui/tabs";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isUuid } from "@/lib/uuid";

/** The header and tabs shared by every part of a job. Each page still checks the owner itself. */
export default async function JobLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const { id } = await params;
  const db = getDb();
  const job = isUuid(id) ? await getJob(db, owner.data.ownerId, id) : null;
  if (!job) notFound();
  const latest = await getLatestFit(db, owner.data.ownerId, job.id);

  return (
    <div className="flex flex-col gap-6">
      <JobHeader job={job} score={latest?.fit.score ?? null}>
        <JobTabs jobId={job.id} />
      </JobHeader>
      {children}
    </div>
  );
}
