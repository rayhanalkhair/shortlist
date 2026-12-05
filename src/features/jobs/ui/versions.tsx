import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { Version } from "@/features/resumes/service";
import { Pill } from "./pill";

/** Every resume version of a job, newest first. */
export async function Versions({ versions }: { versions: Version[] }) {
  const t = await getTranslations("resumes");
  const date = new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });

  return (
    <section aria-labelledby="versions-title" className="flex flex-col gap-1">
      <h2 id="versions-title" className="text-xl font-semibold tracking-tight">
        {t("list")}
      </h2>
      <ul className="flex flex-col">
        {versions.map(({ row, doc }) => {
          const state = doc ? row.status : "writing";
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-3 border-t py-3">
              <Link
                href={`/resumes/${row.id}`}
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
