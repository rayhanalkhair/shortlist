"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";

export function SignInForm() {
  const t = useTranslations("signIn");
  const router = useRouter();
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);

  const schema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .trim()
          .min(1, t("emailRequired"))
          .pipe(z.email(t("emailInvalid"))),
        password: z.string().min(1, t("passwordRequired")),
      }),
    [t],
  );
  type Values = z.infer<typeof schema>;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { error } = await authClient.signIn.email(values);
      if (!error) {
        router.replace("/");
        router.refresh();
        return;
      }
      setFormError(
        error.status === 429 ? t("throttled") : error.status === 401 ? t("invalid") : t("generic"),
      );
    } catch {
      setFormError(t("generic"));
    }
  });

  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;

  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      <Field id={emailId} label={t("email")} error={errors.email?.message}>
        <Input
          id={emailId}
          type="email"
          autoComplete="username"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? `${emailId}-message` : undefined}
          {...register("email")}
        />
      </Field>
      <Field id={passwordId} label={t("password")} error={errors.password?.message}>
        <Input
          id={passwordId}
          type="password"
          autoComplete="current-password"
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? `${passwordId}-message` : undefined}
          {...register("password")}
        />
      </Field>
      {formError ? (
        <p
          role="alert"
          className="rounded-control border-danger bg-danger-soft text-danger border px-3 py-2 text-sm"
        >
          {formError}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={isSubmitting} aria-busy={isSubmitting}>
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
