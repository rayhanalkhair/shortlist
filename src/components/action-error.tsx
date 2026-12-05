import { CircleAlert, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/** A failed action. `blocked` is the quota state: amber, and the message names the reset time. */
export function ActionError({ message, blocked }: { message: string; blocked: boolean }) {
  const Icon = blocked ? TriangleAlert : CircleAlert;
  return (
    <p
      role="alert"
      className={cn(
        "flex gap-2 rounded-lg px-3 py-2.5 text-[13px]",
        blocked ? "bg-warning-soft text-warning" : "bg-danger-soft text-destructive",
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </p>
  );
}
