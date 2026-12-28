import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Shell } from "@/components/talk/shell";
import { LanguageSelect, personName, useI18n } from "@/lib/talk/i18n";
import { downloadBackup, restoreBackup } from "@/lib/talk/backup";
import { circleNotify, clearSeat, isPrimarySeat, renameMe, setCircleNotify, wipeDevice, cacheSize, purgeMedia, setArchive, archiveEnabled, archiveCount, downloadArchive, clearArchive, archiveItems, restoreFromArchive, type CircleNotify } from "@/lib/talk/model";
import { enableTalkAlerts, readNotify, showTalkPing, subscribeNotify, writeNotify, type NotifyScope } from "@/lib/talk/notify";
import { useTalk, type TalkState } from "@/lib/talk/use-talk";

export const Route = createFileRoute("/profil")({ component: Profil });

function Profil() {
  const talk = useTalk();
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  function fail(error: unknown) {
    const codeName = error instanceof Error ? error.message : "";
    const text = t(`backup.${codeName}`);
    setMessage(text.startsWith("backup.") ? t("profile.fail") : text);
  }

  return (
    <Shell>
      <p className="text-subtle text-xs">{t("profile.kicker")}</p>
      <h1 className="font-serif mt-2 text-4xl">{personName(talk?.me.name ?? t("nav.profile"), t)}</h1>
      <p className="text-muted mt-3 max-w-xl text-sm">{t("profile.lead")}</p>
      <div className="mt-4 max-w-xs">
        <LanguageSelect names />
      </div>

      <form
        className="mt-6 max-w-sm"
        onSubmit={(event) => {
          event.preventDefault();
          renameMe(name);
          setName("");
          setMessage(t("profile.savedName"));
        }}
      >
        <Field
          label={t("profile.name")}
          name="name"
          value={name}
          placeholder={talk ? personName(talk.me.name, t) : ""}
          onChange={(event) => setName(event.target.value)}
        />
        <Button className="mt-3" type="submit" disabled={!name.trim()}>
          {t("profile.save")}
        </Button>
      </form>

      {!isPrimarySeat() ? (
        <Button
          className="mt-4"
          variant="line"
          onClick={() => {
            clearSeat();
            window.location.assign("/");
          }}
        >
          {t("profile.mainSeat")}
        </Button>
      ) : null}

      <h2 className="mt-10 font-serif text-2xl">{t("profile.backup")}</h2>
      <p className="text-muted mt-2 max-w-xl text-sm">{t("profile.backupLead")}</p>
      <form
        className="mt-4 max-w-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void downloadBackup(code)
            .then(() => setMessage(t("profile.downloaded")))
            .catch(fail);
        }}
      >
        <Field
          label={t("profile.code")}
          name="code"
          type="text"
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="submit">{t("profile.download")}</Button>
          <label className="border-line inline-flex min-h-11 cursor-pointer items-center rounded-sm border px-3 text-sm">
            {t("profile.restore")}
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void restoreBackup(file, code)
                  .then(() => setMessage(t("profile.restored")))
                  .catch(fail);
              }}
            />
          </label>
        </div>
      </form>
      {message ? <p className="mt-3 text-sm">{message}</p> : null}

      <Alerts talk={talk} />

      <Storage talk={talk} />

      <h2 className="mt-10 font-serif text-2xl">{t("profile.wipeTitle")}</h2>
      <p className="text-muted mt-2 max-w-xl text-sm">{t("profile.wipeLead")}</p>
      {confirmWipe ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="danger"
            onClick={() => {
              wipeDevice();
              setConfirmWipe(false);
              setMessage(t("profile.wiped"));
            }}
          >
            {t("profile.confirmWipe")}
          </Button>
          <Button variant="quiet" onClick={() => setConfirmWipe(false)}>
            {t("profile.cancel")}
          </Button>
        </div>
      ) : (
        <Button className="mt-3" variant="danger" onClick={() => setConfirmWipe(true)}>
          {t("profile.wipe")}
        </Button>
      )}
    </Shell>
  );
}

function Alerts({ talk }: { talk: TalkState | null }) {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState(readNotify());
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    if (window.location.hash === "#alertes") document.getElementById("alertes")?.scrollIntoView();
    return subscribeNotify(() => setPrefs(readNotify()));
  }, []);

  return (
    <section id="alertes" className="mt-10 max-w-xl">
      <h2 className="font-serif text-2xl">{t("push.title")}</h2>
      <p className="text-muted mt-2 text-sm">{t("push.lead")}</p>
      <p className="text-subtle mt-2 text-sm">{t("push.closed")}</p>
      <p className="mt-3 text-sm font-medium">
        {perm === "denied" ? t("push.denied") : prefs.on && perm === "granted" ? t("push.stateOn") : t("push.stateOff")}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => {
            void enableTalkAlerts().then((next) => setPerm(next === "unsupported" ? "unsupported" : next));
          }}
        >
          {t("push.on")}
        </Button>
        <Button type="button" variant="quiet" onClick={() => writeNotify({ on: false })}>
          {t("push.off")}
        </Button>
        <Button type="button" variant="line" disabled={!prefs.on || perm !== "granted"} onClick={() => void showTalkPing()}>
          {t("push.try")}
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {(["all", "mentions"] as NotifyScope[]).map((scope) => (
          <Button key={scope} type="button" variant={prefs.scope === scope ? "primary" : "line"} onClick={() => writeNotify({ scope })}>
            {t(scope === "all" ? "push.all" : "push.mentions")}
          </Button>
        ))}
      </div>
      {talk ? (
        <ul className="mt-4">
          {talk.db.circles.map((circle) => (
            <li key={circle.id} className="border-line flex min-h-11 items-center justify-between gap-3 border-b py-2">
              <span className="truncate text-sm">{circle.name}</span>
              <select
                className="bg-surface border-line h-11 rounded-md border px-2 text-sm"
                value={circleNotify(talk.db, circle.id, talk.me.id)}
                onChange={(event) => setCircleNotify(circle.id, event.target.value as CircleNotify)}
                aria-label={circle.name}
              >
                <option value="default">{t("push.inherit")}</option>
                <option value="all">{t("push.all")}</option>
                <option value="mentions">{t("push.mentions")}</option>
                <option value="off">{t("push.circleOff")}</option>
              </select>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Storage({ talk }: { talk: TalkState | null }) {
  const { t } = useI18n();
  if (!talk) return null;
  const { total, media } = cacheSize(talk.db);
  const fmt = (n: number) => (n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} Ko` : `${(n / 1024 / 1024).toFixed(1)} Mo`);
  const rows = [
    ["store.circles", talk.db.circles.length],
    ["store.messages", talk.db.messages.length],
    ["store.notes", talk.db.notes.length],
    ["store.polls", talk.db.polls.length],
    ["store.files", talk.db.files.length],
    ["store.lists", talk.db.lists?.length ?? 0],
  ] as const;

  return (
    <section className="mt-10 max-w-xl">
      <h2 className="font-serif text-2xl">{t("store.title")}</h2>
      <p className="text-muted mt-2 text-sm">{t("store.lead")}</p>
      <p className="mt-3 text-sm font-medium">{fmt(total)}</p>
      <p className="text-subtle text-xs">{t("store.media", { size: fmt(media) })}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([key, value]) => (
          <div key={key} className="border-line flex items-baseline justify-between border-b py-1">
            <dt className="text-muted">{t(key)}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Button className="mt-4" variant="line" disabled={media === 0} onClick={() => purgeMedia()}>
        {t("store.purge")}
      </Button>
      <div className="mt-6">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={archiveEnabled()} onChange={(event) => setArchive(event.target.checked)} />
          {t("store.auto")}
        </label>
        <p className="text-subtle mt-1 text-xs">{t("store.autoLead", { n: archiveCount() })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="line" disabled={archiveCount() === 0} onClick={() => downloadArchive()}>
            {t("store.download")}
          </Button>
          <Button type="button" variant="quiet" disabled={archiveCount() === 0} onClick={() => clearArchive()}>
            {t("store.clearArchive")}
          </Button>
        </div>
        {archiveItems().length > 0 ? (
          <ul className="mt-3 max-h-48 overflow-y-auto">
            {archiveItems().slice(0, 20).map((item) => (
              <li key={item.id} className="border-line flex min-h-11 items-center justify-between gap-2 border-b py-1 text-sm">
                <span className="truncate">{item.body || item.name || item.kind}</span>
                <Button type="button" variant="quiet" onClick={() => restoreFromArchive([item.id])}>
                  {t("store.restore")}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
