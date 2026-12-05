import { Check, Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ImportParse } from "../schema";
import { ReviewActions } from "./review-actions";

const month = (value: string | null) => value ?? "";

/** Read-only view of what the AI read, with the one decision: apply or discard. */
export async function ImportReview({
  importId,
  parsed,
  knownSkills,
}: {
  importId: string;
  parsed: ImportParse;
  /** Lower-cased names already in the bank. */
  knownSkills: ReadonlySet<string>;
}) {
  const t = await getTranslations("import");
  const tKinds = await getTranslations("profile.kinds");
  const { header } = parsed;
  const meta = [header.headline, header.location, header.email, header.phone]
    .filter(Boolean)
    .join(" · ");
  const newSkills = parsed.skills.filter((s) => !knownSkills.has(s.name.toLowerCase())).length;
  const empty = parsed.items.length === 0 && parsed.skills.length === 0;

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="flex min-w-0 flex-col">
        {empty ? <p className="border-t py-5">{t("empty")}</p> : null}

        <section className="flex flex-col gap-1 border-t py-5">
          <h2 className="text-muted-foreground text-[13px] font-medium">{t("details")}</h2>
          <p className="text-[17px] font-semibold tracking-tight">{header.fullName}</p>
          {meta ? <p className="text-muted-foreground">{meta}</p> : null}
          {header.links.length > 0 ? (
            <ul className="text-muted-foreground">
              {header.links.map((l) => (
                <li key={l.url}>
                  {l.label}: {l.url}
                </li>
              ))}
            </ul>
          ) : null}
          {parsed.summary ? <p className="mt-1">{parsed.summary}</p> : null}
          <p className="text-muted-foreground mt-1 text-[13px]">{t("detailsNote")}</p>
        </section>

        {parsed.items.map((item, index) => {
          const dates =
            item.startDate || item.endDate || item.isCurrent
              ? `${month(item.startDate)} – ${item.isCurrent ? t("present") : month(item.endDate)}`
              : null;
          return (
            <section
              key={`${item.kind}-${String(index)}`}
              className="flex flex-col gap-1 border-t py-5"
            >
              <h2 className="text-muted-foreground text-[13px] font-medium">{tKinds(item.kind)}</h2>
              <p className="text-[17px] font-semibold tracking-tight">{item.title}</p>
              <p className="tabular text-muted-foreground">
                {[item.org, item.location, dates].filter(Boolean).join(" · ")}
              </p>
              {item.bullets.length > 0 ? (
                <ul className="marker:text-primary mt-2 list-disc space-y-1 pl-5">
                  {item.bullets.map((bullet, i) => (
                    <li key={i}>{bullet}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}

        {parsed.skills.length > 0 ? (
          <section className="flex flex-col gap-2.5 border-t py-5">
            <h2 className="text-muted-foreground text-[13px] font-medium">{t("skills")}</h2>
            <p className="text-muted-foreground text-[13px]">
              {t("skillsNew", { count: newSkills, known: parsed.skills.length - newSkills })}
            </p>
            <ul className="flex flex-wrap gap-2">
              {parsed.skills.map((skill) => {
                const isNew = !knownSkills.has(skill.name.toLowerCase());
                return (
                  <li
                    key={skill.name}
                    className={
                      isNew
                        ? "bg-teal-soft text-teal-soft-foreground flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium"
                        : "ring-border flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium ring-1"
                    }
                  >
                    {isNew ? (
                      <Plus aria-hidden className="size-3.5" />
                    ) : (
                      <Check aria-hidden className="size-3.5" />
                    )}
                    {isNew ? t("isNew", { name: skill.name }) : t("saved", { name: skill.name })}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>

      <aside className="bg-teal-soft flex flex-col gap-3 rounded-2xl p-5 lg:sticky lg:top-6">
        {empty ? null : (
          <div>
            <p className="text-[17px] font-semibold tracking-tight">{t("ready")}</p>
            <p className="text-muted-foreground">
              {t("summaryCount", { entries: parsed.items.length, skills: parsed.skills.length })}
            </p>
          </div>
        )}
        <ReviewActions importId={importId} canApply={!empty} />
      </aside>
    </div>
  );
}
