import { redirect } from "next/navigation";
import { getQuotaUsage } from "@/features/quota/service";
import { QuotaCards } from "@/features/quota/ui/quota-cards";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export default async function QuotaPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  return <QuotaCards usage={await getQuotaUsage(getDb())} />;
}
