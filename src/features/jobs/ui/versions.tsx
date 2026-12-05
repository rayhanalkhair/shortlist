import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { Letter } from "@/features/cover-letters/service";
import type { Version } from "@/features/resumes/service";
import { Pill } from "./pill";

type Entry = Version | Letter;

/** Every resume version of a job, newest first. */
export function Versions({ versions }: { versions: Version[] }) {
  return <VersionList entries={versions} namespace="resumes" base="/resumes" />;
}

/** Every cover letter of a job, newest first. */
export function CoverLetters({ letters }: { letters: Letter[] }) {
  return <VersionList entries={letters} namespace="coverLetters" base="/cover-letters" />;
}

async function VersionList({
  entries,
  namespace,
  base,
}: {
  entries: Entry[];
  namespace: "resumes" | "coverLetters";
  base: string;
}) {
  const t = await getTranslations(namespace);
  const date = new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
  const heading = `${namespace}-title`;

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1">
      <h2 id={heading} className="text-xl font-semibold tracking-tight">
        {t("list")}
      </h2>
      <ul className="flex flex-col">
        {entries.map(({ row, doc }) => {
          const state = doc ? row.status : "writing";
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-3 border-t py-3">
              <Link
                href={`${base}/${row.id}`}
                className="text-primary rounded font-medium underline underline-offset-4"
              >
                {t("version", { n: row.version })}
              </Link>
              <Pill tone={state === "frozen" ? "good" : state === "draft" ? "warn" : "info"}>
                {t(`state.${state}`)}
              </Pill>
              <span className="text-muted-foreground text-xs">
                {t("made", { date: date.format(row.createdAt) })}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
