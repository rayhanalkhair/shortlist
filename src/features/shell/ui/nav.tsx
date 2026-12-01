"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ITEMS = [{ href: "/profile", key: "profile" }] as const;

/**
 * Primary navigation. From the `sm` width up the links sit in the bar; on phones they collapse into a
 * disclosure button (a plain button + list, so it needs no pointer and no extra library).
 * `actions` (language, sign out) are rendered inside the collapsed menu on phones.
 */
export function Nav({ actions }: { actions: ReactNode }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuId = useId();

  const links = ITEMS.map((item) => {
    const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={current ? "page" : undefined}
          onClick={() => {
            setOpen(false);
          }}
          className={cn(
            "rounded-control hover:bg-hover inline-flex min-h-11 items-center px-3 text-sm font-medium sm:min-h-10",
            current && "bg-accent-soft text-accent",
          )}
        >
          {t(item.key)}
        </Link>
      </li>
    );
  });

  return (
    <nav aria-label={t("label")} className="flex items-center gap-2">
      <ul className="hidden items-center gap-1 sm:flex">{links}</ul>
      <div className="hidden items-center gap-2 sm:flex">{actions}</div>

      <Button
        variant="ghost"
        size="icon"
        className="sm:hidden"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("menu")}
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
      </Button>

      {open ? (
        <div
          id={menuId}
          className="border-line bg-surface shadow-popover absolute inset-x-0 top-full z-10 flex flex-col gap-2 border-b p-4 sm:hidden"
        >
          <ul className="flex flex-col gap-1">{links}</ul>
          <div className="border-line flex flex-wrap items-center gap-2 border-t pt-3">
            {actions}
          </div>
        </div>
      ) : null}
    </nav>
  );
}
