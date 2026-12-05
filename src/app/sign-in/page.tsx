import { getTranslations } from "next-intl/server";
import { APP } from "@/config/app";
import { SignInForm } from "@/features/auth/ui/sign-in-form";

export default async function SignInPage() {
  const t = await getTranslations("signIn");
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center gap-8 bg-[radial-gradient(900px_520px_at_50%_0%,var(--teal-soft)_0%,transparent_70%)] px-4 py-16">
      <p className="absolute top-7 left-8 flex items-center gap-2 text-base font-semibold tracking-tight">
        <span aria-hidden className="bg-primary size-2.5 rounded-full" />
        {APP.name}
      </p>
      <div className="flex flex-col items-center gap-2.5 text-center">
        <h1 className="text-5xl leading-none font-semibold tracking-[-0.045em]">{t("welcome")}</h1>
        <p className="text-muted-foreground text-base">{t("description")}</p>
      </div>
      <div className="w-full max-w-[21.5rem]">
        <SignInForm />
      </div>
    </main>
  );
}
