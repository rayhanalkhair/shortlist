"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { ActionError } from "@/components/action-error";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";

/** Writes a new item with AI. A retry after a lost answer sends the same key, so it cannot double. */
export function AiWriteButton({
  write,
  base,
  outline,
  label,
  writing,
  note,
}: {
  write: (key: string) => Promise<Result<{ id: string }>>;
  /** The route the new item opens under. */
  base: "/resumes" | "/cover-letters";
  outline: boolean;
  label: string;
  writing: string;
  note: string;
}) {
  const tErr = useTranslations("profile.error");
  const router = useRouter();
  const key = useRef<string | null>(null);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const run = () => {
    if (pending) return;
    setError(null);
    key.current ??= crypto.randomUUID();
    const sent = key.current;
    startTransition(async () => {
      try {
        const result = await write(sent);
        if (result.ok) {
          key.current = null;
          router.push(`${base}/${result.data.id}`);
          return;
        }
        if (result.error.code === "unauthorized") {
          router.replace("/sign-in");
          return;
        }
        setError({ message: result.error.message, blocked: result.error.code === "limit" });
      } catch {
        setError({ message: tErr("generic"), blocked: false });
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-2.5">
      {error ? <ActionError {...error} /> : null}
      <Button
        variant={outline ? "outline" : "default"}
        aria-disabled={pending}
        aria-busy={pending}
        onClick={run}
      >
        <Sparkles aria-hidden />
        {pending ? writing : label}
      </Button>
      <p className="text-muted-foreground text-xs">{note}</p>
      <p role="status" className="sr-only">
        {pending ? writing : ""}
      </p>
    </div>
  );
}
