import { redirect } from "next/navigation";
import { InstallCapture } from "@/features/intake/capture/ui/install";
import { requireOwner } from "@/lib/auth/guard";

export default async function CaptureSettingsPage() {
  const owner = await requireOwner();
  if (!owner.ok) redirect("/sign-in");
  return <InstallCapture />;
}
