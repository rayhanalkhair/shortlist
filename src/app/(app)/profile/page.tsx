import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireOwner } from "@/lib/auth/guard";

// Placeholder until the profile UI (task 2.3) replaces it.
export default async function ProfilePage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const t = await getTranslations("profile");
  return <h1 className="text-2xl font-semibold">{t("title")}</h1>;
}
