import { getTranslations } from "next-intl/server";
import { Brand } from "@/features/share/ui/view/brand";

/** The one answer for an unknown, expired or revoked link. */
export default async function LinkNotFound() {
  const t = await getTranslations("reviewer");
  return (
    <div className="flex min-h-svh flex-col">
      <Brand />
      <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-2.5 px-5 py-10 text-center">
        <p aria-hidden className="text-muted-foreground text-6xl leading-none font-semibold">
          404
        </p>
        <h1 className="text-xl font-semibold tracking-tight">{t("goneHeading")}</h1>
        <p className="text-muted-foreground">{t("goneBody")}</p>
      </main>
    </div>
  );
}
