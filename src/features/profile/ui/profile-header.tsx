"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { HeaderForm } from "./header-form";
import type { ProfileView } from "./view";

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

/** Name, headline and the two main actions. The details form opens in place. */
export function ProfileHeader({ profile }: { profile: ProfileView }) {
  const t = useTranslations("profile");
  const [editing, setEditing] = useState(false);
  const meta = [profile.headline, profile.location, profile.email].filter(Boolean).join(" · ");

  return (
    <section aria-label={t("details.title")} className="flex flex-col gap-4">
      <div className="bg-teal-soft flex flex-wrap items-center gap-5 rounded-2xl p-6">
        <div
          aria-hidden
          className="bg-ai flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold text-white"
        >
          {initialsOf(profile.fullName) || "·"}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="text-4xl leading-tight font-semibold tracking-[-0.035em]">
            {profile.fullName || t("title")}
          </h1>
          {meta ? <p className="text-muted-foreground">{meta}</p> : null}
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            aria-expanded={editing}
            onClick={() => {
              setEditing((v) => !v);
            }}
          >
            {t("editDetails")}
          </Button>
          <Button render={<Link href="/profile/import" />}>
            <Upload aria-hidden />
            {t("importResume")}
          </Button>
        </div>
      </div>
      {editing ? (
        <HeaderForm
          profile={profile}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </section>
  );
}
