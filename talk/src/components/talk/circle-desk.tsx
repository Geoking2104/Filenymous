import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import * as Tabs from "@radix-ui/react-tabs";
import { ArrowLeft, BarChart3, Hash, ListChecks, Paperclip, Pin, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Area, Field } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Poster } from "@/components/talk/poster";
import { LanguageSelect, personName, systemText, useI18n } from "@/lib/talk/i18n";
import { cn } from "@/lib/cn";
import { signalTyping, useRelayOpen, useRoom, type TalkState } from "@/lib/talk/use-talk";
import { useCircleCall } from "@/lib/talk/call";
import {
  REACTIONS,
  addFile,
  addListItem,
  addNote,
  closeCircle,
  closePoll,
  createPoll,
  formatBytes,
  formatDay,
  formatTime,
  forwardMessage,
  leaveCircle,
  markRead,
  openOtherSeat,
  reactTo,
  readersHere,
  recallMessage,
  removeFile,
  removeListItem,
  removeMember,
  removeNote,
  roleIn,
  sendAudio,
  sendImage,
  sendLocation,
  sendMessage,
  sendVideo,
  setAllowRelay,
  setMemberMuted,
  setMemberRole,
  setNotice,
  setRetention,
  RETENTIONS,
  clearHistory,
  editMessage,
  eraseMessage,
  toggleBlock,
  toggleListItem,
  toggleStar,
  blockedIds,
  unreadCount,
  vote,
  type PollKind,
} from "@/lib/talk/model";

const CHANNELS = [
  { id: "discussion", label: "ch.discussion", icon: Hash },
  { id: "mur", label: "ch.mur", icon: Pin },
  { id: "sondage", label: "ch.sondage", icon: BarChart3 },
  { id: "liste", label: "ch.liste", icon: ListChecks },
  { id: "fichiers", label: "ch.fichiers", icon: Paperclip },
] as const;

const EMOJI = ["👍", "🙂", "❤️", "🔥", "🙏", "✅"];
const NAME_COLORS = ["#5865f2", "#3ba55d", "#faa61a", "#eb459e", "#00a8fc", "#ed4245"];

function nameColor(name: string) {
  let n = 0;
  for (const char of name) n += char.charCodeAt(0);
  return NAME_COLORS[n % NAME_COLORS.length];
}

function MessageBody({ text, names }: { text: string; names: string[] }) {
  const usable = [...names.filter((name) => name.trim().length > 1), "tous"].sort((a, b) => b.length - a.length);
  if (!usable.length || !text.includes("@")) return text;
  const re = new RegExp(`(@(?:${usable.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "gi");
  return text.split(re).map((part, index) =>
    part.startsWith("@") && usable.some((name) => name.toLowerCase() === part.slice(1).toLowerCase()) ? (
      <span key={index} className="text-accent font-medium">
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

export function CircleDesk({ id, talk }: { id: string; talk: TalkState }) {
  const circle = talk.db.circles.find((item) => item.id === id);
  const room = useRoom(talk.me.id, circle?.id);
  const relayUp = useRelayOpen();
  const call = useCircleCall(circle?.id, talk.me.id);
  const online = room.online;
  const [poster, setPoster] = useState(false);
  const [people, setPeople] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [forwardFor, setForwardFor] = useState<string | null>(null);
  const [noticeDraft, setNoticeDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [imageNote, setImageNote] = useState("");
  const [recording, setRecording] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const [tab, setTab] = useState("discussion");
  const [reactFor, setReactFor] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const typedAt = useRef(0);
  const { t, intl } = useI18n();

  const messages = useMemo(
    () => talk.db.messages.filter((m) => m.circleId === id).sort((a, b) => a.ts - b.ts),
    [talk.db.messages, id],
  );
  const needle = query.trim().toLowerCase();
  const hidden = new Set(blockedIds(talk.db, id, talk.me.id));
  const shown = (needle
    ? messages.filter(
        (message) =>
          message.kind !== "system" &&
          (message.body.toLowerCase().includes(needle) || message.authorName.toLowerCase().includes(needle)),
      )
    : messages
  ).filter((message) => message.kind === "system" || !hidden.has(message.authorId));

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  useEffect(() => {
    if (!circle) return;
    if (unreadCount(talk.db, id, talk.me.id) > 0) markRead(id);
  }, [circle, talk.db, id, talk.me.id]);

  if (!circle) {
    return (
      <div className="px-4 py-8">
        <h1 className="font-serif text-3xl">{t("desk.missing")}</h1>
        <p className="text-muted mt-2 text-sm">{t("desk.missingBody")}</p>
        <Link to="/" className="text-accent mt-6 inline-flex min-h-11 items-center text-sm">
          {t("desk.back")}
        </Link>
      </div>
    );
  }

  const role = roleIn(circle, talk.me.id);
  const silenced = circle.members.some((member) => member.id === talk.me.id && member.muted);
  const closed = Boolean(circle.closesAt && circle.closesAt < Date.now());
  const relayOn = circle.allowRelay !== false && relayUp;
  const direct = online.length > 0;
  const present = online
    .map((pid) => talk.db.profiles.find((p) => p.id === pid)?.name)
    .filter((name): name is string => Boolean(name));
  const reply = messages.find((m) => m.id === replyTo);

  useEffect(() => {
    setDraft(sessionStorage.getItem(`talk-draft:${id}`) ?? "");
    setPicked([]);
    setPicking(false);
  }, [id]);

  useEffect(() => {
    if (editing) return;
    sessionStorage.setItem(`talk-draft:${id}`, draft);
  }, [draft, editing, id]);

  function submit() {
    if (editing) {
      editMessage(editing, draft);
      setEditing(null);
      setDraft("");
      return;
    }
    guardedSend(circle!.id, draft, replyTo ?? undefined, direct);
    setDraft("");
    setReplyTo(null);
  }

  function onDraft(value: string) {
    setDraft(value);
    const now = Date.now();
    if (now - typedAt.current < 1200) return;
    typedAt.current = now;
    signalTyping(talk.me.id, talk.me.name, circle!.id);
  }

  const mentionQuery = draft.match(/(^|\s)@([^\s@]*)$/)?.[2] ?? null;
  const mentions =
    mentionQuery === null
      ? []
      : circle.members
          .filter((member) => member.id !== talk.me.id && member.name.toLowerCase().startsWith(mentionQuery.toLowerCase()))
          .slice(0, 5);

  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="bg-bg flex min-h-0 flex-1 flex-col">
      <header className="border-line bg-surface flex h-14 shrink-0 items-center gap-2 border-b px-2 md:px-4">
        <Link to="/" aria-label={t("nav.circles")} className="text-muted inline-flex size-11 items-center justify-center md:hidden">
          <ArrowLeft className="size-4 rtl:-scale-x-100" />
        </Link>
        <span className="bg-accent text-accent-fg flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
          {circle.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{circle.name}</p>
          <p className="text-subtle truncate text-xs">
            {t("desk.members", { n: circle.members.length })}
            {" · "}
            {direct ? t("desk.live") : relayOn ? t("desk.relay") : t("desk.device")}
          </p>
        </div>
        <button type="button" className="text-muted hover:text-fg min-h-11 px-2 text-sm" onClick={() => (call.phase === "idle" ? void call.start(false) : call.hangup())}>
          {call.phase === "idle" ? t("conv.call") : t("conv.hangup")}
        </button>
        <button type="button" className="text-muted hover:text-fg hidden min-h-11 px-2 text-sm sm:inline-flex" onClick={() => (call.phase === "idle" ? void call.start(true) : call.hangup())}>
          {t("conv.video")}
        </button>
        <button type="button" className="text-muted hover:text-fg min-h-11 px-2 text-sm" onClick={() => setPicking((value) => !value)}>
          {t("conv.select")}
        </button>
        <button type="button" className="text-muted hover:text-fg inline-flex size-11 items-center justify-center" aria-label={t("desk.peopleTitle")} onClick={() => setPeople(true)}>
          <Users className="size-4" />
        </button>
      </header>
      {(call.localStream?.getVideoTracks().length || call.remoteStream?.getVideoTracks().length) ? (
        <div className="bg-surface flex gap-2 px-4 py-2">
          {call.localStream ? <video autoPlay muted playsInline ref={(node) => { if (node) node.srcObject = call.localStream; }} className="bg-raised h-28 w-40 rounded-md object-cover" /> : null}
          {call.remoteStream ? <video autoPlay playsInline ref={(node) => { if (node) node.srcObject = call.remoteStream; }} className="bg-raised h-28 w-40 rounded-md object-cover" /> : null}
        </div>
      ) : null}
      <Tabs.List aria-label={t("nav.channels")} className="border-line bg-surface flex gap-1 overflow-x-auto border-b px-2">
        {CHANNELS.map((channel) => (
          <Tabs.Trigger
            key={channel.id}
            value={channel.id}
            className="text-muted hover:text-fg data-[state=active]:text-accent data-[state=active]:border-accent flex min-h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium"
          >
            <channel.icon className="size-4 shrink-0" />
            {t(channel.label)}
          </Tabs.Trigger>
        ))}
      </Tabs.List>

        <Tabs.Content value="discussion" className="flex min-h-0 flex-1 flex-col outline-none">
          {circle.notice ? (
            <p className="bg-surface text-fg border-line mx-4 mt-3 rounded-md border px-3 py-2 text-sm">{circle.notice}</p>
          ) : null}
          <label className="px-4 pt-3">
            <span className="sr-only">{t("conv.search")}</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("conv.search")}
              className="bg-input text-fg placeholder:text-subtle focus-visible:outline-accent h-9 w-full rounded-md px-3 text-sm outline-none focus-visible:outline-2"
            />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto py-3">
            {shown.map((message, index) => {
              const day = formatDay(message.ts, intl);
              const previous = index > 0 ? formatDay(shown[index - 1].ts, intl) : "";
              const mine = message.authorId === talk.me.id;
              const quoted = message.replyTo ? messages.find((item) => item.id === message.replyTo) : undefined;
              const color = nameColor(message.authorName);
              return (
                <div key={message.id}>
                  {day !== previous ? (
                    <div className="my-2 flex items-center gap-3 px-4">
                      <span className="bg-line h-px flex-1" />
                      <span className="text-subtle text-xs font-medium">{day}</span>
                      <span className="bg-line h-px flex-1" />
                    </div>
                  ) : null}
                  {message.kind === "system" ? (
                    <p className="text-subtle px-4 py-2 text-center text-sm">{systemText(message.body, t)}</p>
                  ) : (
                    <article className={cn("flex items-end gap-2 px-3 py-1", mine ? "flex-row-reverse" : "")}>
                      {picking ? (
                        <input
                          type="checkbox"
                          className="mb-2 size-4"
                          checked={picked.includes(message.id)}
                          onChange={() => setPicked((list) => (list.includes(message.id) ? list.filter((item) => item !== message.id) : [...list, message.id]))}
                          aria-label={t("conv.select")}
                        />
                      ) : null}
                      {!mine ? (
                        <span
                          className="mb-1 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                          style={{ background: color }}
                        >
                          {message.authorName.slice(0, 1).toUpperCase()}
                        </span>
                      ) : null}
                      <div className={cn("max-w-[min(100%,28rem)]", mine && "items-end")}>
                        {!mine ? (
                          <h2 className="text-subtle mb-0.5 text-xs">
                            <span className="font-semibold" style={{ color }}>
                              {personName(message.authorName, t)}
                            </span>
                            <time className="ms-2" dateTime={new Date(message.ts).toISOString()}>
                              {formatTime(message.ts, intl)}
                            </time>
                          </h2>
                        ) : null}
                        <div className={cn("rounded-2xl px-3 py-2", mine ? "bg-accent text-accent-fg rounded-ee-md" : "bg-raised text-fg rounded-es-md", message.mentions?.includes(talk.me.id) && "ring-accent ring-2")}>
                        {quoted ? (
                          <p className="border-line text-muted mt-1 line-clamp-2 border-s-2 ps-2 text-sm">
                            {personName(quoted.authorName, t)} — {quoted.recalled ? t("conv.recalled") : quoted.body}
                          </p>
                        ) : null}
                        {message.forwardedFrom ? (
                          <p className="text-subtle text-xs">{t("conv.forwarded", { name: personName(message.forwardedFrom, t) })}</p>
                        ) : null}
                        {message.recalled ? (
                          <p className="text-subtle text-[15px] italic leading-snug">{t("conv.recalled")}</p>
                        ) : message.kind === "image" && message.image ? (
                          <img src={message.image.dataUrl} alt={message.body} className="mt-1 max-h-64 max-w-full rounded-md" />
                        ) : message.kind === "audio" && message.audio ? (
                          <audio controls src={message.audio.dataUrl} className="mt-1 max-w-full" />
                        ) : message.kind === "video" && message.video ? (
                          <video controls src={message.video.dataUrl} className="mt-1 max-h-64 max-w-full rounded-md" />
                        ) : message.kind === "location" && message.location ? (
                          <a
                            className="mt-1 inline-flex min-h-11 items-center text-sm underline"
                            href={`https://www.openstreetmap.org/?mlat=${message.location.lat}&mlon=${message.location.lng}#map=16/${message.location.lat}/${message.location.lng}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t("conv.place")} · {message.body}
                          </a>
                        ) : (
                          <p className="whitespace-pre-wrap text-[15px] leading-snug">
                            <MessageBody text={message.body} names={circle.members.map((member) => member.name)} />
                            {message.editedAt ? <span className={cn("ms-2 text-xs", mine ? "text-accent-fg/80" : "text-subtle")}>{t("conv.edited")}</span> : null}
                          </p>
                        )}
                        </div>
                        {mine ? (
                          <time className="text-subtle mt-0.5 block text-end text-xs" dateTime={new Date(message.ts).toISOString()}>
                            {formatTime(message.ts, intl)}
                          </time>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {REACTIONS.map((reaction) => {
                            const count = message.reactions[reaction.id]?.length ?? 0;
                            if (!count) return null;
                            const on = message.reactions[reaction.id]?.includes(talk.me.id);
                            return (
                              <button
                                key={reaction.id}
                                type="button"
                                onClick={() => reactTo("message", message.id, reaction.id)}
                                className={
                                  on
                                    ? "border-accent bg-accent/20 text-fg min-h-8 rounded-full border px-2 text-xs"
                                    : "border-line bg-surface text-muted min-h-8 rounded-full border px-2 text-xs"
                                }
                              >
                                {t(`react.${reaction.id}`)}
                                <span className="ml-1 tabular-nums">{count}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                            onClick={() => setReactFor(reactFor === message.id ? null : message.id)}
                          >
                            {t("desk.react")}
                          </button>
                          <button
                            type="button"
                            className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                            onClick={() => toggleStar(message.id)}
                          >
                            {message.starred?.includes(talk.me.id) ? t("conv.starred") : t("conv.star")}
                          </button>
                          {!message.recalled && message.kind === "text" ? (
                            <button
                              type="button"
                              className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                              onClick={() => void navigator.clipboard.writeText(message.body)}
                            >
                              {t("conv.copy")}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                            onClick={() => setReplyTo(message.id)}
                          >
                            {t("desk.reply")}
                          </button>
                          {mine && !message.recalled && message.kind === "text" && Date.now() - message.ts < 120_000 ? (
                            <button
                              type="button"
                              className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                              onClick={() => recallMessage(message.id)}
                            >
                              {t("conv.recall")}
                            </button>
                          ) : null}
                          {mine && !message.recalled && message.kind === "text" ? (
                            <button
                              type="button"
                              className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                              onClick={() => {
                                setEditing(message.id);
                                setDraft(message.body);
                                setReplyTo(null);
                              }}
                            >
                              {t("conv.edit")}
                            </button>
                          ) : null}
                          {(mine || role === "organisateur") ? (
                            <button
                              type="button"
                              className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                              onClick={() => eraseMessage(message.id)}
                            >
                              {t("conv.erase")}
                            </button>
                          ) : null}
                          {!message.recalled && talk.db.circles.length > 1 ? (
                            <button
                              type="button"
                              className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                              onClick={() => setForwardFor(forwardFor === message.id ? null : message.id)}
                            >
                              {t("conv.forward")}
                            </button>
                          ) : null}
                        </div>
                        {forwardFor === message.id ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {talk.db.circles
                              .filter((item) => item.id !== circle.id)
                              .map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  className="bg-surface text-fg min-h-11 rounded-md px-2 text-sm"
                                  onClick={() => {
                                    forwardMessage(message.id, item.id);
                                    setForwardFor(null);
                                  }}
                                >
                                  {item.name}
                                </button>
                              ))}
                          </div>
                        ) : null}
                        {readersHere(talk.db, message, talk.me.id).length > 0 ? (
                          <p className="text-subtle text-xs">{t("conv.readBy", { names: readersHere(talk.db, message, talk.me.id).join(", ") })}</p>
                        ) : null}
                        {reactFor === message.id ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {REACTIONS.map((reaction) => (
                              <button
                                key={reaction.id}
                                type="button"
                                className="bg-surface text-fg min-h-11 rounded-md px-2 text-sm"
                                onClick={() => {
                                  reactTo("message", message.id, reaction.id);
                                  setReactFor(null);
                                }}
                              >
                                {t(`react.${reaction.id}`)}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </article>
                  )}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
          {picked.length > 0 ? (
            <div className="flex items-center gap-3 px-4 py-1">
              <span className="text-muted text-sm">{picked.length}</span>
              <button
                type="button"
                className="text-danger min-h-11 text-sm"
                onClick={() => {
                  picked.forEach((item) => eraseMessage(item));
                  setPicked([]);
                  setPicking(false);
                }}
              >
                {t("conv.erase")}
              </button>
            </div>
          ) : null}
          <form
            className="shrink-0 px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {mentions.length > 0 ? (
              <ul className="bg-surface mb-1 rounded-lg py-1">
                {mentions.map((member) => (
                  <li key={member.id}>
                    <button
                      type="button"
                      className="hover:bg-raised min-h-11 w-full px-3 text-start text-sm"
                      onClick={() =>
                        setDraft((current) => current.replace(/(^|\s)@([^\s@]*)$/, `$1@${member.name} `))
                      }
                    >
                      @{member.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {room.typing.length > 0 ? (
              <p className="text-subtle mb-1 text-xs">
                {room.typing.length === 1 ? t("conv.typing", { name: room.typing[0] }) : t("conv.typingMany")}
              </p>
            ) : null}
            {editing ? (
              <p className="bg-surface text-muted flex items-center justify-between gap-2 rounded-t-lg px-3 py-2 text-sm">
                <span className="truncate">{t("conv.editing")}</span>
                <button
                  type="button"
                  className="min-h-11 px-2"
                  onClick={() => {
                    setEditing(null);
                    setDraft("");
                  }}
                >
                  {t("desk.remove")}
                </button>
              </p>
            ) : null}
            {reply && !editing ? (
              <p className="bg-surface text-muted flex items-center justify-between gap-2 rounded-t-lg px-3 py-2 text-sm">
                <span className="truncate">{t("desk.replyTo", { name: personName(reply.authorName, t) })}</span>
                <button type="button" className="min-h-11 px-2" onClick={() => setReplyTo(null)}>
                  {t("desk.remove")}
                </button>
              </p>
            ) : null}
            {closed ? (
              <p className="text-muted text-sm">{t("desk.closedRead")}</p>
            ) : silenced ? (
              <p className="text-muted text-sm">{t("conv.silenced")}</p>
            ) : (
              <div className={cn("border-line bg-input border px-3", reply || editing ? "rounded-b-lg" : "rounded-lg")}>
                <div className="flex items-center gap-1 pt-2">
                  {EMOJI.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="hover:bg-raised min-h-11 min-w-11 rounded-md text-base"
                      onClick={() => setDraft((current) => `${current}${emoji}`)}
                    >
                      {emoji}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="text-muted hover:text-fg ms-auto min-h-11 px-2 text-sm"
                    onClick={() => fileRef.current?.click()}
                  >
                    {t("conv.image")}
                  </button>
                  <button
                    type="button"
                    className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                    onClick={() => setDraft((current) => `${current}@tous `)}
                  >
                    @
                  </button>
                  <button
                    type="button"
                    className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                    onClick={() => {
                      if (recording && recRef.current) {
                        recRef.current.stop();
                        return;
                      }
                      void navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
                        const rec = new MediaRecorder(stream);
                        const chunks: Blob[] = [];
                        rec.ondataavailable = (event) => {
                          if (event.data.size) chunks.push(event.data);
                        };
                        rec.onstop = () => {
                          stream.getTracks().forEach((track) => track.stop());
                          setRecording(false);
                          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
                          if (blob.size > 280_000) {
                            setImageNote(t("conv.audioBig"));
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => sendAudio(circle.id, String(reader.result || ""), direct);
                          reader.readAsDataURL(blob);
                        };
                        recRef.current = rec;
                        rec.start();
                        setRecording(true);
                        window.setTimeout(() => {
                          if (rec.state === "recording") rec.stop();
                        }, 15_000);
                      }).catch(() => setImageNote(t("conv.mic")));
                    }}
                  >
                    {recording ? t("conv.stop") : t("conv.audio")}
                  </button>
                  <button
                    type="button"
                    className="text-muted hover:text-fg min-h-11 px-2 text-sm"
                    onClick={() => {
                      if (!navigator.geolocation) {
                        setImageNote(t("conv.placeNo"));
                        return;
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) => sendLocation(circle.id, pos.coords.latitude, pos.coords.longitude, direct),
                        () => setImageNote(t("conv.placeNo")),
                        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8000 },
                      );
                    }}
                  >
                    {t("conv.place")}
                  </button>
                  <button type="button" className="text-muted hover:text-fg min-h-11 px-2 text-sm" onClick={() => docRef.current?.click()}>
                    {t("conv.file")}
                  </button>
                  <button type="button" className="text-muted hover:text-fg min-h-11 px-2 text-sm" onClick={() => videoRef.current?.click()}>
                    {t("conv.video")}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      if (!file.type.startsWith("image/") || file.size > 280_000) {
                        setImageNote(t("conv.imageBig"));
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => {
                        sendImage(circle.id, String(reader.result || ""), file.name, direct);
                        setImageNote("");
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                  <input
                    ref={docRef}
                    type="file"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file || file.size > 280_000) {
                        setImageNote(t("conv.imageBig"));
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => addFile(circle.id, file, String(reader.result || ""));
                      reader.readAsDataURL(file);
                    }}
                  />
                  <input
                    ref={videoRef}
                    type="file"
                    accept="video/*"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file || file.size > 280_000 || !file.type.startsWith("video/")) {
                        setImageNote(t("conv.imageBig"));
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => sendVideo(circle.id, String(reader.result || ""), file.name, direct);
                      reader.readAsDataURL(file);
                    }}
                  />
                </div>
                <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">{t("desk.message")}</span>
                  <textarea
                    value={draft}
                    onChange={(event) => onDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        submit();
                      }
                    }}
                    rows={1}
                    placeholder={role ? t("desk.placeholder", { name: circle.name }) : t("desk.placeholderJoin")}
                    className="text-fg placeholder:text-subtle max-h-32 w-full resize-none bg-transparent py-3 text-base outline-none"
                  />
                </label>
                <Button type="submit" disabled={!draft.trim()} className="mb-1.5">
                  {editing ? t("conv.save") : t("desk.send")}
                </Button>
                </div>
              </div>
            )}
            {imageNote ? <p className="text-subtle mt-1 text-xs">{imageNote}</p> : null}
            {call.failed ? <p className="text-subtle mt-1 text-xs">{t("conv.callFail")}</p> : null}
            {call.phase !== "idle" ? <p className="text-subtle mt-1 text-xs">{t("conv.callOn")}</p> : null}
            <p className="text-subtle mt-1 text-xs">
              {direct
                ? t("desk.liveWith", { names: present.join(", ") || t("desk.otherSeat") })
                : relayOn
                  ? t("desk.relayHint")
                  : t("desk.alone")}
            </p>
          </form>
        </Tabs.Content>

        <Tabs.Content value="mur" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none">
          <Wall circleId={circle.id} talk={talk} />
        </Tabs.Content>
        <Tabs.Content value="sondage" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none">
          <Polls circleId={circle.id} talk={talk} />
        </Tabs.Content>
        <Tabs.Content value="liste" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none">
          <SharedList circleId={circle.id} talk={talk} />
        </Tabs.Content>
        <Tabs.Content value="fichiers" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none">
          <Files circleId={circle.id} talk={talk} />
        </Tabs.Content>

      <Poster circle={circle} open={poster} onOpenChange={setPoster} canRevoke={role === "organisateur"} />
      <Modal open={people} onOpenChange={setPeople} title={t("desk.peopleTitle")} description={t("desk.peopleBody")}>
        <ul>
          {circle.members.map((member) => (
            <li key={member.id} className="border-line flex min-h-11 items-center justify-between gap-3 border-b py-2">
              <span>
                <span className="block text-sm">{member.name}</span>
                <span className="text-subtle text-xs">{member.role === "organisateur" ? t("desk.organizes") : t("desk.member")}</span>
              </span>
              {role === "organisateur" && member.id !== talk.me.id ? (
                <span className="flex flex-wrap justify-end gap-1">
                  <Button variant="quiet" onClick={() => guardedSetRole(circle.id, member.id, member.role === "organisateur" ? "membre" : "organisateur")}>
                    {member.role === "organisateur" ? t("conv.demote") : t("conv.promote")}
                  </Button>
                  <Button variant="quiet" onClick={() => setMemberMuted(circle.id, member.id, !member.muted)}>
                    {member.muted ? t("conv.unmute") : t("conv.muteMember")}
                  </Button>
                  <Button variant="quiet" onClick={() => toggleBlock(circle.id, member.id)}>
                    {blockedIds(talk.db, circle.id, talk.me.id).includes(member.id) ? t("conv.unblock") : t("conv.block")}
                  </Button>
                  <Button variant="quiet" onClick={() => removeMember(circle.id, member.id)}>
                    {t("desk.remove")}
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-subtle mt-3 text-sm">{t("desk.removeHint")}</p>
        <div className="mt-3 flex flex-col">
          <button type="button" className="text-muted hover:text-fg min-h-11 text-start text-sm" onClick={() => setPoster(true)}>
            {t("desk.invite")}
          </button>
          <button type="button" className="text-muted hover:text-fg min-h-11 text-start text-sm" onClick={() => openOtherSeat(circle)}>
            {t("desk.otherSeat")}
          </button>
          <button type="button" className="text-muted hover:text-fg min-h-11 text-start text-sm" onClick={() => setAllowRelay(circle.id, circle.allowRelay === false)}>
            {circle.allowRelay === false ? t("desk.relayAllow") : t("desk.relayCut")}
          </button>
          {role === "organisateur" ? (
            <label className="text-muted flex min-h-11 items-center gap-2 text-sm">
              {t("desk.retention")}
              <select
                className="bg-surface border-line h-11 rounded-md border px-2 text-sm"
                value={circle.retention}
                onChange={(event) => setRetention(circle.id, event.target.value as typeof circle.retention)}
              >
                {RETENTIONS.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {role === "organisateur" ? (
          <form
            className="mt-4 flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setNotice(circle.id, noticeDraft);
              setNoticeDraft("");
            }}
          >
            <label className="text-sm">
              {t("conv.notice")}
              <textarea
                value={noticeDraft}
                onChange={(event) => setNoticeDraft(event.target.value)}
                placeholder={circle.notice || t("conv.noticePh")}
                rows={2}
                className="bg-input text-fg placeholder:text-subtle mt-1 w-full rounded-md px-3 py-2 text-base outline-none"
              />
            </label>
            <Button type="submit">{t("conv.save")}</Button>
          </form>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {role ? (
            <Button
              variant="danger"
              onClick={() => {
                leaveCircle(circle.id);
                setPeople(false);
              }}
            >
              {t("desk.leave")}
            </Button>
          ) : null}
          {role === "organisateur" ? (
            <Button
              variant="quiet"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                clearHistory(circle.id);
                setConfirmClear(false);
                setPeople(false);
              }}
            >
              {confirmClear ? t("conv.clearYes") : t("conv.clear")}
            </Button>
          ) : null}
          {role === "organisateur" ? (
            <Button
              variant="danger"
              onClick={() => {
                closeCircle(circle.id);
                setPeople(false);
              }}
            >
              {t("desk.close")}
            </Button>
          ) : null}
        </div>
      </Modal>
    </Tabs.Root>
  );
}

function Wall({ circleId, talk }: { circleId: string; talk: TalkState }) {
  const { t, intl } = useI18n();
  const [text, setText] = useState("");
  const notes = talk.db.notes.filter((note) => note.circleId === circleId);
  const circle = talk.db.circles.find((item) => item.id === circleId);
  return (
    <div>
      <p className="text-muted mb-4 max-w-xl text-sm">{t("desk.wallLead")}</p>
      <form
        className="mb-6 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addNote(circleId, text);
          setText("");
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t("desk.note")}</span>
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={280}
            placeholder={t("desk.notePh")}
            className="border-line bg-surface text-fg placeholder:text-subtle focus-visible:outline-accent h-11 w-full rounded-lg border px-3 text-base outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
          />
        </label>
        <Button type="submit" disabled={!text.trim()}>
          {t("desk.post")}
        </Button>
      </form>
      <ul>
        {notes.map((note) => {
          const org = circle?.members.some((m) => m.id === talk.me.id && m.role === "organisateur");
          return (
            <li key={note.id} className="border-line border-b py-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-medium">{personName(note.authorName, t)}</h2>
                <time className="text-subtle text-xs tabular-nums">{formatTime(note.ts, intl)}</time>
              </div>
              <p className="mt-1">{note.text}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {REACTIONS.map((reaction) => {
                  const count = note.reactions[reaction.id]?.length ?? 0;
                  const on = note.reactions[reaction.id]?.includes(talk.me.id);
                  return (
                    <button
                      key={reaction.id}
                      type="button"
                      onClick={() => reactTo("note", note.id, reaction.id)}
                      className={
                        on
                          ? "border-accent bg-accent/10 text-accent min-h-11 rounded-lg border px-2 text-sm"
                          : "border-line bg-surface text-muted min-h-11 rounded-lg border px-2 text-sm"
                      }
                    >
                      {t(`react.${reaction.id}`)}
                      {count ? <span className="ml-1 tabular-nums">{count}</span> : null}
                    </button>
                  );
                })}
                {note.authorId === talk.me.id || org ? (
                  <button type="button" className="text-muted min-h-11 px-2 text-sm" onClick={() => removeNote(note.id)}>
                    {t("desk.remove")}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Polls({ circleId, talk }: { circleId: string; talk: TalkState }) {
  const { t } = useI18n();
  const polls = talk.db.polls.filter((poll) => poll.circleId === circleId);
  const [question, setQuestion] = useState("");
  const [kind, setKind] = useState<PollKind>("single");
  const [options, setOptions] = useState(`${t("poll.a")}\n${t("poll.b")}`);
  const [anonymous, setAnonymous] = useState(false);
  const [allowChange, setAllowChange] = useState(true);
  const circle = talk.db.circles.find((item) => item.id === circleId);

  return (
    <div>
      <form
        className="border-line mb-8 border-b pb-6"
        onSubmit={(event) => {
          event.preventDefault();
          createPoll({
            circleId,
            question,
            kind,
            options: kind === "yesno" ? [t("yes"), t("no")] : kind === "scale" ? ["1", "2", "3", "4", "5"] : options.split("\n"),
            anonymous,
            allowChange,
          });
          setQuestion("");
        }}
      >
        <Field label={t("desk.question")} name="question" value={question} onChange={(event) => setQuestion(event.target.value)} />
        <fieldset className="mt-3">
          <legend className="text-muted mb-1 text-sm">{t("desk.shape")}</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["single", "desk.kindSingle"],
                ["multiple", "desk.kindMulti"],
                ["yesno", "desk.kindYesno"],
                ["scale", "desk.kindScale"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="kind" checked={kind === value} onChange={() => setKind(value)} />
                {t(label)}
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "single" || kind === "multiple" ? (
          <Area
            className="mt-3"
            label={t("desk.choices")}
            name="options"
            value={options}
            onChange={(event) => setOptions(event.target.value)}
          />
        ) : null}
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
          {t("desk.hideNames")}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={allowChange} onChange={(event) => setAllowChange(event.target.checked)} />
          {t("desk.changeMind")}
        </label>
        {anonymous ? <p className="text-subtle text-sm">{t("desk.anonNote")}</p> : null}
        <Button className="mt-3" type="submit" disabled={!question.trim()}>
          {t("desk.startPoll")}
        </Button>
      </form>
      <ul className="space-y-8">
        {polls.map((poll) => {
          const total = Object.values(poll.votes).filter((list) => list.length).length;
          const org = circle?.members.some((m) => m.id === talk.me.id && m.role === "organisateur");
          return (
            <li key={poll.id}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-serif text-2xl">{poll.question}</h2>
                <span className="text-subtle text-xs tabular-nums">
                  {t("desk.votes", { n: total })}
                  {poll.closed ? ` · ${t("desk.closedTag")}` : ""}
                </span>
              </div>
              <ul className="mt-3">
                {poll.options.map((option) => {
                  const voters = Object.entries(poll.votes)
                    .filter(([, ids]) => ids.includes(option.id))
                    .map(([pid]) => pid);
                  const mine = poll.votes[talk.me.id]?.includes(option.id);
                  const names = voters
                    .map((pid) => {
                      if (pid === talk.me.id) return t("desk.youWord");
                      return personName(
                        circle?.members.find((m) => m.id === pid)?.name ??
                          talk.db.profiles.find((p) => p.id === pid)?.name ??
                          "Siège",
                        t,
                      );
                    })
                    .join(", ");
                  return (
                    <li key={option.id} className="border-line border-b">
                      <button
                        type="button"
                        disabled={poll.closed}
                        onClick={() => vote(poll.id, option.id)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-start"
                      >
                        <span>
                          <span className={mine ? "text-accent" : ""}>{option.label}</span>
                          {!poll.anonymous && names ? <span className="text-subtle mt-0.5 block text-xs">{names}</span> : null}
                        </span>
                        <span className="tabular-nums">{voters.length}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {poll.authorId === talk.me.id || org ? (
                <Button className="mt-3" variant="quiet" disabled={poll.closed} onClick={() => closePoll(poll.id)}>
                  {poll.closed ? t("desk.closedPoll") : t("desk.closePoll")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Files({ circleId, talk }: { circleId: string; talk: TalkState }) {
  const { t, intl } = useI18n();
  const files = talk.db.files.filter((file) => file.circleId === circleId);
  const [error, setError] = useState<string | null>(null);
  const circle = talk.db.circles.find((item) => item.id === circleId);

  return (
    <div>
      <p className="text-muted max-w-xl text-sm">{t("desk.filesLead")}</p>
      <label className="border-line mt-4 flex min-h-11 cursor-pointer items-center justify-center border border-dashed text-sm">
        {t("desk.dropFile")}
        <input
          type="file"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              const code = addFile(circleId, file, String(reader.result ?? ""));
              setError(code ? t(`file.${code}`) : null);
            };
            reader.readAsDataURL(file);
          }}
        />
      </label>
      {error ? <p className="text-danger mt-2 text-sm">{error}</p> : null}
      <ul className="mt-4">
        {files.map((file) => {
          const org = circle?.members.some((m) => m.id === talk.me.id && m.role === "organisateur");
          return (
            <li key={file.id} className="border-line flex items-center justify-between gap-3 border-b py-3">
              <div className="min-w-0">
                <a className="block truncate text-sm underline-offset-2 hover:underline" href={file.dataUrl} download={file.name}>
                  {file.name}
                </a>
                <p className="text-subtle text-xs">
                  {personName(file.authorName, t)} · {formatBytes(file.size, intl)} · {formatDay(file.ts, intl)}
                </p>
              </div>
              {file.authorId === talk.me.id || org ? (
                <Button variant="quiet" onClick={() => removeFile(file.id)}>
                  {t("desk.remove")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SharedList({ circleId, talk }: { circleId: string; talk: TalkState }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const circle = talk.db.circles.find((c) => c.id === circleId);
  const isOrg = circle?.members.some((m) => m.id === talk.me.id && m.role === "organisateur") ?? false;
  const items = (talk.db.lists ?? []).filter((item) => item.circleId === circleId).sort((a, b) => Number(a.done) - Number(b.done) || b.ts - a.ts);
  const open = items.filter((item) => !item.done).length;

  return (
    <div>
      <p className="text-muted mb-3 text-sm">{t("list.lead", { n: open })}</p>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          addListItem(circleId, text);
          setText("");
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("list.placeholder")}
          className="bg-input text-fg placeholder:text-subtle focus-visible:outline-accent h-11 min-w-0 flex-1 rounded-md px-3 text-base outline-none focus-visible:outline-2"
        />
        <Button type="submit" disabled={!text.trim()}>{t("list.add")}</Button>
      </form>
      {items.length === 0 ? (
        <p className="text-subtle text-sm">{t("list.empty")}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id} className="border-line flex min-h-11 items-center gap-3 border-b py-2">
              <button
                type="button"
                aria-pressed={item.done}
                onClick={() => toggleListItem(item.id)}
                className={cn("flex size-6 shrink-0 items-center justify-center rounded border", item.done ? "border-accent bg-accent text-accent-fg" : "border-line")}
              >
                {item.done ? "✓" : ""}
              </button>
              <span className={cn("min-w-0 flex-1 text-sm", item.done && "text-subtle line-through")}>{item.text}</span>
              <span className="text-subtle text-xs">{item.authorName}</span>
              {item.authorId === talk.me.id || isOrg ? (
                <button type="button" className="text-muted hover:text-fg min-h-11 px-2 text-sm" onClick={() => removeListItem(item.id)}>
                  {t("conv.erase")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
