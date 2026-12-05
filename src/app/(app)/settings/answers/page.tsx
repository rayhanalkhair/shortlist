import { redirect } from "next/navigation";
import { listAnswers } from "@/features/apply/answers/service";
import { AnswerBank } from "@/features/apply/answers/ui/answer-bank";
import { requireOwner } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export default async function AnswersPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  const rows = await listAnswers(getDb(), owner.data.ownerId);

  return (
    <div className="max-w-2xl">
      <AnswerBank answers={rows.map(({ id, key, label, text }) => ({ id, key, label, text }))} />
    </div>
  );
}
