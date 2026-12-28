import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Shell } from "@/components/talk/shell";
import { personName, useI18n } from "@/lib/talk/i18n";
import { adoptSeat, joinCircle, renameMe, type JoinResult } from "@/lib/talk/model";
import { useTalk } from "@/lib/talk/use-talk";

export const Route = createFileRoute("/rejoindre")({ component: Join });

type Invite = { circleId: string; secret: string; exp: number; seat?: string; seatName?: string };

function readInvite(): Invite | null {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const circleId = hash.get("circle");
  const secret = hash.get("invite");
  if (!circleId || !secret) return null;
  return {
    circleId,
    secret,
    exp: Number(hash.get("exp") || "0"),
    seat: hash.get("seat") ?? undefined,
    seatName: hash.get("seatName") ?? undefined,
  };
}

function Join() {
  const talk = useTalk();
  const { t } = useI18n();
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);
  const [result, setResult] = useState<JoinResult | null>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    const next = readInvite();
    if (next?.seat && next.seatName) adoptSeat(next.seat, next.seatName);
    setInvite(next);
  }, []);

  const circle = talk && invite ? talk.db.circles.find((item) => item.id === invite.circleId) : undefined;

  return (
    <Shell>
      <p className="text-subtle text-xs">{t("join.kicker")}</p>
      <h1 className="font-serif mt-2 text-4xl">{circle ? circle.name : t("join.title")}</h1>
      {invite === undefined || !talk ? (
        <p className="text-muted mt-3 text-sm">{t("join.reading")}</p>
      ) : !invite ? (
        <p className="text-muted mt-3 max-w-xl text-sm">{t("join.needLink")}</p>
      ) : result?.ok ? (
        <div className="mt-4">
          <p className="text-muted max-w-xl text-sm">
            {result.already ? t("join.already") : t("join.joined")} {t("join.stay")}
          </p>
          <Link to="/cercle/$id" params={{ id: result.circleId }} className={buttonVariants({ className: "mt-5" })}>
            {t("join.open")}
          </Link>
        </div>
      ) : (
        <div className="mt-4 max-w-xl">
          <p className="text-muted text-sm">
            {circle ? t("join.withBlurb", { blurb: circle.blurb }) : t("join.notOnDevice")}
          </p>
          {talk.me.name === "Invité" && !invite.seat ? (
            <form
              className="mt-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim()) renameMe(name);
              }}
            >
              <Field label={t("profile.name")} name="name" value={name} onChange={(event) => setName(event.target.value)} />
              <Button className="mt-3" type="submit" variant="line" disabled={!name.trim()}>
                {t("join.keepName")}
              </Button>
            </form>
          ) : (
            <p className="mt-4 text-sm">{t("join.seat", { name: personName(talk.me.name, t) })}</p>
          )}
          {result && !result.ok ? <p className="text-danger mt-3 text-sm">{t(`err.${result.reason}`)}</p> : null}
          <Button
            className="mt-5"
            disabled={!circle}
            onClick={() => {
              if (!invite) return;
              if (name.trim()) renameMe(name);
              setResult(joinCircle(invite.circleId, invite.secret, invite.exp));
            }}
          >
            {t("join.go")}
          </Button>
        </div>
      )}
    </Shell>
  );
}
