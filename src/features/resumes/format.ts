/** Shared by the screen preview and the PDF, so both read the same. The template is English. */
export const SECTION_TITLES = {
  experience: "Experience",
  project: "Projects",
  education: "Education",
  certification: "Certifications",
} as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2021-03-01" → "Mar 2021". */
function month(date: string): string {
  const [year = "", mm = ""] = date.split("-");
  return `${MONTHS[Number(mm) - 1] ?? ""} ${year}`.trim();
}

export function period(item: {
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
}): string {
  const start = item.startDate ? month(item.startDate) : "";
  const end = item.isCurrent ? "Present" : item.endDate ? month(item.endDate) : "";
  return [start, end].filter(Boolean).join(" - ");
}
