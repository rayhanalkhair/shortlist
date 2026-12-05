"use client";

import {
  Briefcase,
  Globe,
  Inbox,
  LogOut,
  MessageSquareText,
  Settings,
  Sparkles,
  Upload,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { APP } from "@/config/app";
import { setLocale } from "@/i18n/actions";
import type { Locale } from "@/i18n/messages";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";
import type { QuotaLevel } from "@/features/quota/format";

/** One model's usage today, ready to show. Built on the server so no date crosses to the browser. */
export interface UsageView {
  label: string;
  percent: number;
  level: QuotaLevel;
  reset: string;
}

const barColor: Record<QuotaLevel, string> = {
  ok: "bg-ai",
  high: "bg-warning",
  full: "bg-destructive",
};

/** The sidebar: grouped navigation, AI usage, language and sign out. A drawer on phones. */
export function AppSidebar({ usage, locale }: { usage: UsageView[] | null; locale: Locale }) {
  const t = useTranslations("nav");
  const tq = useTranslations("quota");
  const pathname = usePathname();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const [pending, startTransition] = useTransition();
  const [signOutFailed, setSignOutFailed] = useState(false);

  const onProfile = pathname === "/profile";
  const onImport = pathname.startsWith("/profile/import");
  const worst = usage?.reduce<QuotaLevel>(
    (acc, u) => (u.level === "full" || acc === "full" ? "full" : u.level === "high" ? "high" : acc),
    "ok",
  );
  const aiLabel =
    usage === null
      ? tq("unavailable")
      : worst === "full"
        ? t("aiFull")
        : worst === "high"
          ? t("aiHigh")
          : t("aiReady");

  return (
    <Sidebar>
      <SidebarHeader className="px-4 pt-5 pb-1">
        <Link
          href="/"
          className="text-sidebar-foreground flex items-center gap-2 rounded-md px-1 text-base font-semibold tracking-tight"
        >
          <span aria-hidden className="bg-sidebar-primary size-2.5 rounded-full" />
          {APP.name}
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <nav aria-label={t("label")}>
          <SidebarGroup>
            <SidebarGroupLabel>{t("search")}</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={pathname.startsWith("/jobs")}
                  render={
                    <Link
                      href="/jobs"
                      onClick={() => {
                        setOpenMobile(false);
                      }}
                    />
                  }
                >
                  <Briefcase aria-hidden />
                  {t("jobs")}
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={pathname.startsWith("/leads")}
                  render={
                    <Link
                      href="/leads"
                      onClick={() => {
                        setOpenMobile(false);
                      }}
                    />
                  }
                >
                  <Inbox aria-hidden />
                  {t("leads")}
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>{t("prep")}</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={pathname.startsWith("/prep")}
                  render={
                    <Link
                      href="/prep/stories"
                      onClick={() => {
                        setOpenMobile(false);
                      }}
                    />
                  }
                >
                  <MessageSquareText aria-hidden />
                  {t("stories")}
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupLabel>{t("library")}</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={onProfile}
                  render={
                    <Link
                      href="/profile"
                      onClick={() => {
                        setOpenMobile(false);
                      }}
                    />
                  }
                >
                  <User aria-hidden />
                  {t("profile")}
                </SidebarMenuButton>
                <SidebarMenuSub>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton
                      isActive={onImport}
                      render={
                        <Link
                          href="/profile/import"
                          onClick={() => {
                            setOpenMobile(false);
                          }}
                        />
                      }
                    >
                      <Upload aria-hidden />
                      <span>{t("importResume")}</span>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                </SidebarMenuSub>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={pathname.startsWith("/settings")}
                  render={
                    <Link
                      href="/settings"
                      onClick={() => {
                        setOpenMobile(false);
                      }}
                    />
                  }
                >
                  <Settings aria-hidden />
                  {t("settings")}
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>

      <SidebarFooter className="gap-1 px-3 pb-4">
        <Popover>
          <PopoverTrigger
            className={cn(
              "text-sidebar-foreground hover:bg-sidebar-accent focus-visible:ring-sidebar-ring flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] font-medium outline-none focus-visible:ring-2 max-sm:h-11",
              worst === "full" && "text-red-300",
              worst === "high" && "text-amber-200",
            )}
          >
            <Sparkles aria-hidden className="text-sidebar-primary size-4" />
            {aiLabel}
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="w-64 gap-3">
            <p className="text-[13px] font-semibold">{tq("label")}</p>
            {usage === null ? (
              <p className="text-muted-foreground text-xs">{tq("unavailable")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {usage.map((u) => (
                  <li key={u.label}>
                    <div
                      role="meter"
                      aria-label={u.label}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={u.percent}
                      aria-valuetext={tq("usage", {
                        model: u.label,
                        percent: u.percent,
                        reset: u.reset,
                      })}
                      className="flex flex-col gap-1.5"
                    >
                      <span className="tabular flex justify-between text-xs">
                        <span>{u.label}</span>
                        <span className="font-semibold">
                          {u.percent}%{u.level !== "ok" ? ` ${tq(`level.${u.level}`)}` : ""}
                        </span>
                      </span>
                      <span aria-hidden className="bg-border h-1 overflow-hidden rounded-full">
                        <span
                          className={cn("block h-full rounded-full", barColor[u.level])}
                          style={{ width: `${String(u.percent)}%` }}
                        />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-muted-foreground text-xs">
              {tq("resets", { reset: usage?.[0]?.reset ?? "07:00 WIB" })}
            </p>
          </PopoverContent>
        </Popover>

        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  await setLocale({ locale: locale === "en" ? "id" : "en" });
                  router.refresh();
                });
              }}
            >
              <Globe aria-hidden />
              {t("language")}: {locale === "en" ? "English" : "Bahasa Indonesia"}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              disabled={pending}
              onClick={() => {
                setSignOutFailed(false);
                startTransition(async () => {
                  const result = await authClient.signOut().catch(() => null);
                  if (!result || result.error) {
                    setSignOutFailed(true);
                    return;
                  }
                  router.replace("/sign-in");
                  router.refresh();
                });
              }}
            >
              <LogOut aria-hidden />
              {t("signOut")}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        {signOutFailed ? (
          <p role="alert" className="px-2 text-xs font-medium text-red-300">
            {t("signOutFailed")}
          </p>
        ) : null}
      </SidebarFooter>
    </Sidebar>
  );
}
