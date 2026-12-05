import { redirect } from "next/navigation";
import { PrefsForm } from "@/features/intake/prefs/ui/prefs-form";
import { getPrefs } from "@/features/intake/prefs/service";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export default async function PreferencesPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  return <PrefsForm prefs={await getPrefs(getDb(), owner.data.ownerId)} />;
}
