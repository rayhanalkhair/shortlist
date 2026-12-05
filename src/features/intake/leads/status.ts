/** Shared with the client: no database imports here. */
export const LEAD_STATUSES = ["new", "dismissed", "promoted"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_PAGE_SIZE = 25;

export const isLeadStatus = (value: unknown): value is LeadStatus =>
  typeof value === "string" && (LEAD_STATUSES as readonly string[]).includes(value);
