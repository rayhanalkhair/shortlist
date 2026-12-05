import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSharedResume } from "@/features/share/service";
import { ReviewerView } from "@/features/share/ui/view/reviewer-view";
import { getDb } from "@/lib/db";

// The headers in next.config.ts say the same; these cover a copy of the page saved or proxied.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * Public on purpose (spec §12): a reviewer has no account. The share token is the only thing that
 * opens it, and it reads nothing but what `getSharedResume` returns.
 */
export default async function ReviewerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getSharedResume(getDb(), token);
  if (!view) notFound();
  return <ReviewerView token={token} view={view} />;
}
