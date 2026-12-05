import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listStories } from "@/features/prep/stories/service";
import { NewStory } from "@/features/prep/stories/ui/new-story";
import { StoryCard } from "@/features/prep/stories/ui/story-card";
import { getBank } from "@/features/profile/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

// The draft button's action runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

export default async function StoriesPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");

  const db = getDb();
  const stories = await listStories(db, owner.data.ownerId);
  const bank = await getBank(db, owner.data.ownerId);
  const items = bank.items.map((i) => ({
    id: i.id,
    label: [i.title, i.org].filter(Boolean).join(", "),
  }));
  const t = await getTranslations("stories");

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em]">{t("heading")}</h1>
        <p className="text-muted-foreground">{t("lead")}</p>
      </div>
      <NewStory items={items} />
      {stories.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <section aria-labelledby="stories-list">
          <h2 id="stories-list" className="text-xl font-semibold tracking-tight">
            {t("list")}
          </h2>
          <ul className="flex flex-col">
            {stories.map((story) => {
              const { row, itemIds, revision, errors, warnings } = story;
              const { approved, needsReview, fromAnswer } = story;
              return (
                <StoryCard
                  key={row.id}
                  items={items}
                  story={{
                    id: row.id,
                    status: approved ? "approved" : needsReview ? "review" : "draft",
                    revision,
                    errors,
                    warnings,
                    fromAnswer,
                    values: {
                      title: row.title,
                      situation: row.situation,
                      task: row.task,
                      action: row.action,
                      result: row.result,
                      tags: row.tags,
                      itemIds,
                    },
                  }}
                />
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
