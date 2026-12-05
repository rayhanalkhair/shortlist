import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";

/**
 * A label, a control and its message in one place. The caller passes the same `id` to the control
 * and sets `aria-describedby` to `${id}-message` when there is an error or hint.
 */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-message`} role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-message`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
