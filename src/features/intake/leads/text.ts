/** Shorter than this, a description is a teaser and the person is asked for the post. */
const MIN_DESCRIPTION = 80;

/** A lead's own posting as job text, headed by what the source said about it; null without one. */
export function jobTextFromLead(lead: {
  title: string;
  company: string | null;
  location: string | null;
  description: string | null;
}): string | null {
  if (!lead.description || lead.description.length < MIN_DESCRIPTION) return null;
  const heading = lead.company ? `${lead.title} at ${lead.company}` : lead.title;
  return [heading, lead.location, "", lead.description].filter((line) => line !== null).join("\n");
}
