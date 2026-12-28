import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { BellOff, Mail, Pin, Plus, Search, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/talk/mark";
import { LanguageSelect, personName, useI18n } from "@/lib/talk/i18n";
import { useTalk } from "@/lib/talk/use-talk";
import { cn } from "@/lib/cn";
import { formatTime, isMuted, isPinned, markUnread, renameMe, toggleMute, togglePin, unreadCount } from "@/lib/talk/model";

export function Inbox({ pane }: { pane: "chats" | "people" }) {
  const talk = useTalk();
  const navigate = useNavigate();
  const { t, intl } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const needle = query.trim().toLowerCase();

  const circles = useMemo(() => {
    if (!talk) return [];
    return [...talk.db.circles].sort((a, b) => {
      const pin = Number(isPinned(talk.db, b.id, talk.me.id)) - Number(isPinned(talk.db, a.id, talk.me.id));
      if (pin) return pin;
      const lastOf = (id: string) => talk.db.messages.reduce((max, message) => (message.circleId === id ? Math.max(max, message.ts) : max), 0);
      return lastOf(b.id) - lastOf(a.id);
    });
  }, [talk]);

  const hits =
    talk && needle
      ? talk.db.messages
          .filter((message) => message.kind !== "system" && `${message.body} ${message.authorName}`.toLowerCase().includes(needle))
          .slice(-8)
          .reverse()
      : [];

  const people = talk
    ? Array.from(
        new Map(
          talk.db.circles.flatMap((circle) =>
            circle.members.filter((member) => member.id !== talk.me.id).map((member) => [member.id, { name: member.name, circle: circle.name, circleId: circle.id }] as const),
          ),
        ),
      )
    : [];

  return (
    <div className="bg-surface flex h-full min-h-0 w-full flex-col">
      <div className="border-line flex h-14 items-center gap-2 border-b px-3">
        <Mark className="size-7 md:hidden" />
        <p className="min-w-0 flex-1 truncate text-base font-semibold">{pane === "people" ? t("conv.contacts") : t("home.title")}</p>
        <LanguageSelect className="w-16 md:hidden" />
        <Link to="/nouveau" aria-label={t("nav.new")} className="text-accent inline-flex size-11 items-center justify-center">
          <Plus className="size-5" />
        </Link>
      </div>
      <label className="border-line relative block border-b px-3 py-2">
        <span className="sr-only">{t("conv.searchAll")}</span>
        <Search className="text-subtle pointer-events-none absolute start-5 top-1/2 size-4 -translate-y-1/2" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("conv.searchAll")}
          className="bg-raised text-fg placeholder:text-subtle focus-visible:outline-accent h-9 w-full rounded-md ps-8 pe-3 text-sm outline-none focus-visible:outline-2"
        />
      </label>
      {talk?.me.name === "Invité" ? (
        <form
          className="flex items-center gap-2 px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            renameMe(name);
            setName("");
          }}
        >
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("home.namePh")}
            className="bg-raised text-fg placeholder:text-subtle h-11 min-w-0 flex-1 rounded-md px-3 text-base outline-none"
          />
          <Button type="submit" disabled={!name.trim()}>
            {t("home.keep")}
          </Button>
        </form>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {hits.length > 0 ? (
          <ul className="border-line border-b py-1">
            {hits.map((message) => (
              <li key={message.id}>
                <button
                  type="button"
                  className="hover:bg-raised flex min-h-11 w-full items-center gap-2 px-3 text-start text-sm"
                  onClick={() => void navigate({ to: "/cercle/$id", params: { id: message.circleId } })}
                >
                  <span className="text-muted shrink-0">{message.authorName}</span>
                  <span className="truncate">{message.kind === "text" ? message.body : t("conv.image")}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {pane === "people" ? (
          people.length === 0 ? (
            <p className="text-muted px-4 py-6 text-sm">{t("home.none")}</p>
          ) : (
            <ul>
              {people.map(([id, person]) => (
                <li key={id}>
                  <button
                    type="button"
                    className="hover:bg-raised flex w-full items-center gap-3 px-3 py-2 text-start"
                    onClick={() => void navigate({ to: "/cercle/$id", params: { id: person.circleId } })}
                  >
                    <span className="bg-accent text-accent-fg flex size-10 items-center justify-center rounded-full text-sm font-semibold">
                      {person.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{person.name}</span>
                      <span className="text-subtle block truncate text-xs">{person.circle}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : !talk ? (
          <p className="text-muted px-4 py-6 text-sm">{t("home.opening")}</p>
        ) : circles.length === 0 ? (
          <p className="text-muted px-4 py-6 text-sm">{t("home.none")}</p>
        ) : (
          <ul>
            {circles
              .filter((circle) => !needle || circle.name.toLowerCase().includes(needle))
              .map((circle) => {
                const last = [...talk.db.messages].filter((message) => message.circleId === circle.id && message.kind !== "system").sort((a, b) => b.ts - a.ts)[0];
                const unread = unreadCount(talk.db, circle.id, talk.me.id);
                const pinned = isPinned(talk.db, circle.id, talk.me.id);
                const muted = isMuted(talk.db, circle.id, talk.me.id);
                const active = pathname.includes(`/cercle/${circle.id}`);
                const preview = !last
                  ? t("home.empty")
                  : last.recalled
                    ? t("conv.recalled")
                    : last.kind === "text"
                      ? last.body
                      : t(last.kind === "audio" ? "conv.audio" : last.kind === "location" ? "conv.place" : last.kind === "video" ? "conv.video" : "conv.image");
                return (
                  <li key={circle.id} className={cn("group flex items-center", active && "bg-raised")}>
                    <button
                      type="button"
                      onClick={() => void navigate({ to: "/cercle/$id", params: { id: circle.id } })}
                      className="hover:bg-raised flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-start"
                    >
                      <span className="bg-accent text-accent-fg relative flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
                        {circle.name.slice(0, 1).toUpperCase()}
                        {unread > 0 && !muted ? (
                          <span className="bg-danger absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white">
                            {unread}
                          </span>
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm", unread > 0 && !muted ? "font-semibold" : "font-medium")}>{circle.name}</span>
                          <span className="text-subtle shrink-0 text-xs tabular-nums">{last ? formatTime(last.ts, intl) : ""}</span>
                        </span>
                        <span className="text-muted line-clamp-1 text-sm">
                          {last ? `${personName(last.authorName, t)} — ${preview}` : preview}
                        </span>
                      </span>
                    </button>
                    <button type="button" aria-label={muted ? t("conv.unmute") : t("conv.mute")} onClick={() => toggleMute(circle.id)} className={cn("inline-flex size-11 items-center justify-center md:opacity-0 md:group-hover:opacity-100", muted ? "text-accent md:opacity-100" : "text-subtle")}>
                      <BellOff className="size-4" />
                    </button>
                    <button type="button" aria-label={pinned ? t("conv.unpin") : t("conv.pin")} onClick={() => togglePin(circle.id)} className={cn("inline-flex size-11 items-center justify-center md:opacity-0 md:group-hover:opacity-100", pinned ? "text-accent md:opacity-100" : "text-subtle")}>
                      <Pin className="size-4" />
                    </button>
                    <button type="button" aria-label={t("conv.markUnread")} onClick={() => markUnread(circle.id)} className="text-subtle inline-flex size-11 items-center justify-center md:opacity-0 md:group-hover:opacity-100">
                      <Mail className="size-4" />
                    </button>
                  </li>
                );
              })}
          </ul>
        )}
      </div>
      <div className="border-line flex items-center gap-2 border-t px-3 py-2 md:hidden">
        <Users className="text-subtle size-4" />
        <Link to="/transparence" className="text-muted min-h-11 text-sm">
          {t("home.who")}
        </Link>
        <Link to="/profil" hash="alertes" className="text-muted ms-auto inline-flex min-h-11 items-center text-sm">
          {t("conv.alerts")}
        </Link>
      </div>
    </div>
  );
}
