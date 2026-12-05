import { getTranslations } from "next-intl/server";
import type { ProfileItemRow } from "@/features/profile/service";
import { period, SECTION_TITLES } from "../format";
import type { ResumeDoc } from "../schema";
import { SourceTrace } from "./source-trace";

/** The resume as the PDF will read, with a source button on every bullet. */
export async function ResumePreview({
  doc,
  items,
}: {
  doc: ResumeDoc;
  /** The bank today, to show what each bullet came from. */
  items: ProfileItemRow[];
}) {
  const t = await getTranslations("resumes");
  const bank = new Map(items.map((i) => [i.id, new Map(i.bullets.map((b) => [b.id, b.text]))]));
  const { header } = doc;
  const heading = "text-muted-foreground mt-4 border-b pb-1 text-xs font-semibold uppercase";

  return (
    // The resume itself is English, whatever the interface language is.
    <article lang="en" className="bg-background min-w-0 rounded-xl border p-5 break-words sm:p-7">
      <h2 className="text-xl font-semibold tracking-tight">{header.fullName}</h2>
      {header.headline ? <p>{header.headline}</p> : null}
      <p className="text-muted-foreground text-[13px]">
        {[header.email, header.phone, header.location].filter(Boolean).join(" · ")}
      </p>
      {header.links.length > 0 ? (
        <p className="text-muted-foreground text-[13px]">
          {header.links.map((l) => `${l.label}: ${l.url}`).join(" · ")}
        </p>
      ) : null}

      {doc.summary ? (
        <>
          <h3 className={heading}>{t("summary")}</h3>
          <p className="mt-1.5 text-[13px]">{doc.summary}</p>
        </>
      ) : null}

      {doc.sections.map((section) => (
        <div key={section.kind}>
          <h3 className={heading}>{SECTION_TITLES[section.kind]}</h3>
          {section.items.map((item) => (
            <div key={item.sourceItemId} className="mt-2 text-[13px]">
              <h4 className="font-semibold">{[item.title, item.org].filter(Boolean).join(", ")}</h4>
              <p className="text-muted-foreground">
                {[period(item), item.location].filter(Boolean).join(" · ")}
              </p>
              <ul className="mt-1 flex flex-col gap-1">
                {item.bullets.map((bullet, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span aria-hidden>•</span>
                    <span className="min-w-0 flex-1">{bullet.text}</span>
                    <SourceTrace
                      n={i + 1}
                      title={item.title}
                      itemId={item.sourceItemId}
                      sources={bullet.sourceBulletIds.flatMap(
                        (id) => bank.get(item.sourceItemId)?.get(id) ?? [],
                      )}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}

      {doc.skills.length > 0 ? (
        <>
          <h3 className={heading}>{t("skills")}</h3>
          <p className="mt-1.5 text-[13px]">{doc.skills.join(", ")}</p>
        </>
      ) : null}
    </article>
  );
}
