import { getTranslations } from "next-intl/server";
import { period, SECTION_TITLES } from "@/features/resumes/format";
import { commentSections, type SharedView } from "../../service";
import { ReviewForm } from "../form/review-form";
import { Brand } from "./brand";

/**
 * The reviewer's page (S22): one resume and nothing else. Links are written as text, so nothing here
 * leads away from a page whose address is the key to it.
 */
export async function ReviewerView({ token, view }: { token: string; view: SharedView }) {
  const { resume } = view;
  const t = await getTranslations("reviewer");
  const { header } = resume;
  const heading = "text-muted-foreground mt-4 border-b pb-1 text-xs font-semibold uppercase";

  return (
    <div className="bg-muted min-h-svh">
      <Brand />
      <main className="mx-auto grid w-full max-w-5xl items-start gap-8 px-5 py-8 sm:px-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em]">
              {t("title")}
            </h1>
            <p className="text-muted-foreground">{t("intro")}</p>
          </div>

          {/* The resume itself is English, whatever the interface language is. */}
          <article
            lang="en"
            className="bg-background min-w-0 rounded-xl border p-5 break-words sm:p-8"
          >
            <h2 className="text-2xl font-semibold tracking-tight">{header.fullName}</h2>
            {header.headline ? <p>{header.headline}</p> : null}
            {header.contact ? (
              <>
                <p className="text-muted-foreground text-[13px]">
                  {[header.contact.email, header.contact.phone, header.contact.location]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {header.contact.links.length > 0 ? (
                  <p className="text-muted-foreground text-[13px]">
                    {header.contact.links.map((l) => `${l.label}: ${l.url}`).join(" · ")}
                  </p>
                ) : null}
              </>
            ) : null}

            {resume.summary ? (
              <>
                <h3 className={heading}>{t("summary")}</h3>
                <p className="mt-1.5 text-sm">{resume.summary}</p>
              </>
            ) : null}

            {resume.sections.map((section) => (
              <div key={section.kind}>
                <h3 className={heading}>{SECTION_TITLES[section.kind]}</h3>
                {section.items.map((item, i) => (
                  <div key={i} className="mt-2 text-sm">
                    <h4 className="font-semibold">
                      {[item.title, item.org].filter(Boolean).join(", ")}
                    </h4>
                    <p className="text-muted-foreground">
                      {[period(item), item.location].filter(Boolean).join(" · ")}
                    </p>
                    <ul className="mt-1 list-disc pl-4">
                      {item.bullets.map((bullet, j) => (
                        <li key={j}>{bullet}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}

            {resume.skills.length > 0 ? (
              <>
                <h3 className={heading}>{t("skills")}</h3>
                <p className="mt-1.5 text-sm">{resume.skills.join(", ")}</p>
              </>
            ) : null}
          </article>
          <p className="text-muted-foreground text-xs">
            {t(header.contact ? "privacyContact" : "privacy")}
          </p>
        </div>
        <aside className="bg-background flex flex-col gap-3.5 rounded-xl border p-5 lg:sticky lg:top-4">
          <h2 className="text-base font-semibold">{t("formTitle")}</h2>
          {view.open ? (
            <ReviewForm token={token} sections={commentSections(resume)} />
          ) : (
            <p className="text-muted-foreground">{t("full")}</p>
          )}
        </aside>
      </main>
    </div>
  );
}
