import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, MessageSquare, Plus, Shield, Users } from "lucide-react";
import { useState } from "react";
import { Inbox } from "@/components/talk/inbox";
import { LanguageSelect, personName, useI18n } from "@/lib/talk/i18n";
import { useTalk } from "@/lib/talk/use-talk";
import { cn } from "@/lib/cn";

export function Shell({ children }: { children: ReactNode; dock?: boolean }) {
  const talk = useTalk();
  const { t } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const path = pathname.replace(/\/$/, "") || "/";
  const home = path === "/";
  const inChat = path.startsWith("/cercle/");
  const [pane, setPane] = useState<"chats" | "people">("chats");

  return (
    <div className="bg-bg flex h-dvh text-fg">
      <nav className="border-line bg-rail hidden w-16 shrink-0 flex-col items-center gap-2 border-e py-3 md:flex" aria-label={t("nav.circles")}>
        <Link to="/profil" aria-label={personName(talk?.me.name ?? t("nav.profile"), t)} className="bg-accent text-accent-fg flex size-11 items-center justify-center rounded-full text-sm font-semibold">
          {(talk?.me.name ?? "P").slice(0, 1).toUpperCase()}
        </Link>
        <button type="button" aria-pressed={pane === "chats"} aria-label={t("home.title")} onClick={() => setPane("chats")} className={cn("flex size-11 items-center justify-center rounded-xl", pane === "chats" ? "bg-surface text-accent" : "text-muted")}>
          <MessageSquare className="size-5" />
        </button>
        <button type="button" aria-pressed={pane === "people"} aria-label={t("conv.contacts")} onClick={() => setPane("people")} className={cn("flex size-11 items-center justify-center rounded-xl", pane === "people" ? "bg-surface text-accent" : "text-muted")}>
          <Users className="size-5" />
        </button>
        <Link to="/nouveau" aria-label={t("nav.new")} className="text-muted hover:text-fg flex size-11 items-center justify-center">
          <Plus className="size-5" />
        </Link>
        <div className="mt-auto flex flex-col items-center gap-2">
          <Link to="/transparence" aria-label={t("nav.privacy")} className="text-muted hover:text-fg flex size-11 items-center justify-center">
            <Shield className="size-5" />
          </Link>
          <Link to="/profil" hash="alertes" className="text-muted hover:text-fg min-h-11 px-1 text-center text-xs">
            {t("conv.alerts")}
          </Link>
          <LanguageSelect className="w-14" />
        </div>
      </nav>
      <aside className={cn("border-line min-h-0 w-full shrink-0 border-e md:flex md:w-[320px]", home ? "flex" : "hidden")}>
        <Inbox pane={pane} />
      </aside>
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", home ? "hidden md:flex" : "flex")}>
        {!home && !inChat ? (
          <header className="border-line bg-surface flex h-12 shrink-0 items-center gap-2 border-b px-2 md:hidden">
            <Link to="/" aria-label={t("nav.home")} className="inline-flex size-11 items-center justify-center">
              <ArrowLeft className="size-4 rtl:-scale-x-100" />
            </Link>
            <LanguageSelect className="ms-auto w-16" />
          </header>
        ) : null}
        <div className={inChat ? "flex min-h-0 flex-1 flex-col" : "min-h-0 flex-1 overflow-y-auto px-4 py-6"}>{children}</div>
      </div>
    </div>
  );
}
