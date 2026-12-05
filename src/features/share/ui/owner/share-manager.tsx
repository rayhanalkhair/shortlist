"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CopyField } from "@/components/copy-field";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pill } from "@/features/jobs/ui/pill";
import { useRunner } from "@/features/profile/ui/use-runner";
import { createLink, revokeLink } from "../../owner-actions";
import { LABEL_MAX } from "../../schema";

export interface LinkRow {
  id: string;
  label: string;
  status: "active" | "expired" | "revoked";
  /** Already worded: version, date and counts. */
  meta: string;
}

const TONE = { active: "good", expired: "plain", revoked: "bad" } as const;

/**
 * Make, copy and revoke share links (S23). The address is shown once, when the link is made: only a
 * hash of its token is stored.
 */
export function ShareManager({
  versions,
  links,
}: {
  /** The frozen versions a new link may point at; one hides the choice. */
  versions: { id: string; label: string }[];
  links: LinkRow[];
}) {
  const t = useTranslations("share");
  const id = useId();
  const { run, pending, error } = useRunner();
  const [versionId, setVersionId] = useState(versions[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [showContact, setShowContact] = useState(false);
  const [made, setMade] = useState<{ id: string; label: string; url: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState("");
  /** The link whose question was just dismissed: its button takes the keyboard back. */
  const [back, setBack] = useState<string | null>(null);
  const done = useRef<HTMLParagraphElement>(null);
  // Opening the question moves the keyboard to its answer; stable, so it happens once.
  const focus = useCallback((element: HTMLButtonElement | null) => element?.focus(), []);

  // The revoke button is gone once it worked; the confirmation takes the keyboard.
  useEffect(() => {
    if (note) done.current?.focus();
  }, [note]);

  const create = () => {
    setNote("");
    run(
      () => createLink({ versionId, label, showContact }),
      ({ id: linkId, token }) => {
        setMade({ id: linkId, label: label.trim(), url: `${window.location.origin}/r/${token}` });
        setLabel("");
        setShowContact(false);
      },
    );
  };

  const revoke = (linkId: string) => {
    setNote("");
    run(
      () => revokeLink({ id: linkId }),
      () => {
        setAsking(null);
        if (made?.id === linkId) setMade(null);
        setNote(t("revokedNow"));
      },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {versions.length > 0 ? (
        <form
          className="bg-background flex flex-col gap-3 rounded-lg border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          {versions.length > 1 ? (
            <FormField id={`${id}-version`} label={t("version")}>
              <select
                id={`${id}-version`}
                className="border-input bg-background focus-visible:ring-ring h-9 w-full min-w-0 rounded-lg border px-2 text-sm outline-none focus-visible:ring-2 max-sm:h-11"
                value={versionId}
                onChange={(e) => {
                  setVersionId(e.target.value);
                }}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </FormField>
          ) : null}
          <FormField id={`${id}-label`} label={t("label")} hint={t("labelHint")}>
            <Input
              id={`${id}-label`}
              maxLength={LABEL_MAX}
              aria-describedby={`${id}-label-message`}
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
              }}
            />
          </FormField>
          <label className="flex min-h-8 items-center gap-2 text-[13px] max-sm:min-h-11">
            <input
              type="checkbox"
              className="accent-primary size-4"
              checked={showContact}
              onChange={(e) => {
                setShowContact(e.target.checked);
              }}
            />
            {t("showContact")}
          </label>
          <Button
            type="submit"
            variant="outline"
            className="max-sm:h-11"
            disabled={pending}
            focusableWhenDisabled
          >
            {t("create")}
          </Button>
          <p className="text-muted-foreground text-xs">{t("expiry")}</p>
        </form>
      ) : (
        <p className="text-muted-foreground text-[13px]">{t("noVersion")}</p>
      )}

      {error ? (
        <p role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : null}

      {/* Always in the page, so that filling it is announced. */}
      <p role="status" className="text-success text-[13px] font-medium empty:sr-only">
        {made ? t("made") : ""}
      </p>
      {made ? (
        <div className="bg-success-soft flex flex-col gap-2 rounded-lg p-3">
          <CopyField label={t("linkFor", { label: made.label })} text={made.url} />
        </div>
      ) : null}

      <p
        ref={done}
        tabIndex={-1}
        role="status"
        className="text-muted-foreground text-xs empty:sr-only"
      >
        {note}
      </p>

      {links.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {links.map((link) => (
            <li
              key={link.id}
              className="bg-background flex flex-col gap-2 rounded-lg border p-3 text-[13px]"
            >
              <p className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 font-semibold break-words">{link.label}</span>
                <Pill tone={TONE[link.status]}>{t(`status.${link.status}`)}</Pill>
              </p>
              <p className="text-muted-foreground text-xs">{link.meta}</p>
              {link.status !== "active" ? null : asking === link.id ? (
                <div role="group" aria-label={t("revokeAsk", { label: link.label })}>
                  <p className="mb-2">{t("revokeWarning")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="destructive-solid"
                      size="sm"
                      ref={focus}
                      disabled={pending}
                      focusableWhenDisabled
                      onClick={() => {
                        revoke(link.id);
                      }}
                    >
                      {t("revokeConfirm")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setAsking(null);
                        setBack(link.id);
                      }}
                    >
                      {t("keep")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="destructive"
                  size="sm"
                  className="self-start"
                  aria-label={t("revokeNamed", { label: link.label })}
                  ref={back === link.id ? focus : undefined}
                  onClick={() => {
                    setAsking(link.id);
                  }}
                >
                  {t("revoke")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
