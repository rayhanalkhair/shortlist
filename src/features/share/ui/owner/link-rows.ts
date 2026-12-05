import { getLocale, getTranslations } from "next-intl/server";
import type { ShareLinkSummary } from "../../service";
import type { LinkRow } from "./share-manager";

export async function dateFormat() {
  return new Intl.DateTimeFormat(await getLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
}

/** Word each link for the list: which resume, when it ends and what came in. */
export async function linkRows(links: ShareLinkSummary[]): Promise<LinkRow[]> {
  const t = await getTranslations("share");
  const date = await dateFormat();
  return links.map((link) => ({
    id: link.id,
    label: link.label,
    status: link.status,
    meta: [
      t("versionName", { title: link.jobTitle ?? t("untitled"), n: link.version }),
      link.revokedAt
        ? t("revokedOn", { date: date.format(link.revokedAt) })
        : t(link.status === "expired" ? "expiredOn" : "expiresOn", {
            date: date.format(link.expiresAt),
          }),
      t("counts", { reviews: link.reviews, comments: link.comments }),
      ...(link.showContact ? [t("withContact")] : []),
    ].join(" · "),
  }));
}
