import { getTranslations } from "next-intl/server";
import type { HumanReview } from "../../service";
import { dateFormat } from "./link-rows";

/**
 * What people sent through a share link, beside the AI critic (S22). Every word of it was typed by
 * a visitor and is shown as text only.
 */
export async function HumanReviews({ reviews }: { reviews: HumanReview[] }) {
  const t = await getTranslations("share");
  const sections = await getTranslations("reviewer.sections");
  const date = await dateFormat();

  return (
    <section
      aria-labelledby="human-title"
      className="bg-muted flex flex-col gap-3 rounded-xl p-3.5"
    >
      <h2 id="human-title" className="text-[13px] font-semibold">
        {t("reviewsTitle")}
      </h2>
      {reviews.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">{t("reviewsEmpty")}</p>
      ) : (
        reviews.map((review) => (
          <article key={review.id} className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium break-words">{review.reviewerName}</h3>
            <p className="text-muted-foreground text-xs break-words">
              {t("via", { label: review.linkLabel, date: date.format(review.createdAt) })}
            </p>
            <ul className="flex flex-col gap-2">
              {review.comments.map((comment) => (
                <li key={comment.id} className="bg-background rounded-lg border p-2.5">
                  <p className="text-muted-foreground text-xs">{sections(comment.section)}</p>
                  <p className="text-[13px] break-words whitespace-pre-wrap">{comment.text}</p>
                </li>
              ))}
            </ul>
          </article>
        ))
      )}
    </section>
  );
}
