import { getTranslations } from "next-intl/server";
import { APP } from "@/config/app";
import { SignInForm } from "@/features/auth/ui/sign-in-form";

export default async function SignInPage() {
  const t = await getTranslations("signIn");
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-12">
      <div className="flex flex-col gap-2">
        <p className="text-muted text-sm font-medium">{APP.name}</p>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted text-sm">{t("description")}</p>
      </div>
      <div className="rounded-card border-line bg-surface border p-6">
        <SignInForm />
      </div>
    </main>
  );
}
