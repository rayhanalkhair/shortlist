import { z } from "zod";

/** AI output for the `import` feature. Strict-mode rules: every field required, nullable not optional. */
export const ImportParse = z.object({
  header: z.object({
    fullName: z.string(),
    headline: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    location: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), url: z.string() })),
  }),
  summary: z.string().nullable(),
  items: z.array(
    z.object({
      kind: z.enum(["experience", "project", "education", "certification"]),
      title: z.string(),
      org: z.string().nullable(),
      location: z.string().nullable(),
      startDate: z.string().nullable(), // "YYYY-MM"
      endDate: z.string().nullable(),
      isCurrent: z.boolean(),
      bullets: z.array(z.string()),
    }),
  ),
  skills: z.array(z.object({ name: z.string(), category: z.string().nullable() })),
});

export type ImportParse = z.infer<typeof ImportParse>;
