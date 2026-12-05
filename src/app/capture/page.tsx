import { getTranslations } from "next-intl/server";
import { APP } from "@/config/app";
import { CapturePanel } from "@/features/intake/capture/ui/capture-panel";
import { requireOwner } from "@/lib/auth/guard";

// Saving runs the AI call (spec §3). Next reads this literal.
export const maxDuration = 60;

/**
 * Public on purpose, and outside the app shell: a signed-out visitor's browser must receive the page
 * and keep it before going to sign in. It reads no data. Saving is an `ownerAction`.
 */
export default async function CapturePage() {
  const owner = await requireOwner();
  const t = await getTranslations("capture");

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8">
      <p className="flex items-center gap-2 text-base font-semibold tracking-tight">
        <span aria-hidden className="bg-primary size-2.5 rounded-full" />
        {APP.name}
      </p>
      <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em]">{t("heading")}</h1>
      <CapturePanel signedIn={owner.ok} />
    </main>
  );
}
