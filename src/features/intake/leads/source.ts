/**
 * Where a lead came from, as the inbox names it. The feeds ask to be named and linked (their terms,
 * read 2026-12-05), with an ordinary followed link.
 */
export const SOURCE_NAMES = {
  email_glints: { name: "Glints alert", home: null },
  email_jobstreet: { name: "JobStreet alert", home: null },
  email_linkedin: { name: "LinkedIn alert", home: null },
  email_other: { name: "Job alert", home: null },
  himalayas: { name: "Himalayas", home: "https://himalayas.app" },
  remoteok: { name: "Remote OK", home: "https://remoteok.com" },
  jobicy: { name: "Jobicy", home: "https://jobicy.com" },
  greenhouse: { name: "Greenhouse board", home: null },
  lever: { name: "Lever board", home: null },
  ashby: { name: "Ashby board", home: null },
} as const;
