/** Tracker constants shared by the server and the browser (no database imports here). */
export const JOB_STATUSES = [
  "saved",
  "applying",
  "applied",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_PAGE_SIZE = 25;
export const JOB_PAGE_MAX = 100;

export const isJobStatus = (value: unknown): value is JobStatus =>
  JOB_STATUSES.includes(value as JobStatus);
