import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Area, Field } from "@/components/ui/field";
import { Shell } from "@/components/talk/shell";
import { useI18n } from "@/lib/talk/i18n";
import { createCircle, type ModelId, type Retention } from "@/lib/talk/model";

export const Route = createFileRoute("/nouveau")({ component: NewCircle });

const MODEL_IDS: ModelId[] = ["famille", "association", "evenement", "projet"];
const RETENTION_IDS: Retention[] = ["24h", "7j", "30j", "1a", "permanent"];

function NewCircle() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [model, setModel] = useState<ModelId>("famille");
  const [name, setName] = useState("");
  const [blurb, setBlurb] = useState("");
  const [retention, setRetention] = useState<Retention>("7j");
  const [policy, setPolicy] = useState<"organisateurs" | "tous">("organisateurs");

  return (
    <Shell>
      <h1 className="font-serif text-4xl">{t("new.title")}</h1>
      <p className="text-muted mt-2 max-w-xl text-sm">{t("new.lead")}</p>
      <form
        className="mt-6"
        onSubmit={(event) => {
          event.preventDefault();
          const id = createCircle({
            name,
            model,
            retention,
            invitePolicy: policy,
            blurb: blurb || t(`model.${model}Line`),
          });
          if (id) void navigate({ to: "/cercle/$id", params: { id } });
        }}
      >
        <fieldset>
          <legend className="text-muted mb-2 text-sm">{t("new.model")}</legend>
          {MODEL_IDS.map((id) => (
            <label key={id} className="border-line flex min-h-11 cursor-pointer gap-3 border-b py-3">
              <input
                type="radio"
                name="model"
                className="mt-1"
                checked={model === id}
                onChange={() => {
                  setModel(id);
                  if (id === "evenement") setRetention("24h");
                  if (id === "famille") setRetention("7j");
                }}
              />
              <span>
                <span className="block text-sm font-medium">{t(`model.${id}`)}</span>
                <span className="text-muted block text-sm">{t(`model.${id}Line`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="mt-5 grid gap-4">
          <Field label={t("new.name")} name="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={60} />
          <Area
            label={t("new.blurb")}
            name="blurb"
            value={blurb}
            onChange={(event) => setBlurb(event.target.value)}
            maxLength={140}
          />
        </div>
        <fieldset className="mt-5">
          <legend className="text-muted mb-2 text-sm">{t("new.keep")}</legend>
          <div className="flex flex-wrap gap-2">
            {RETENTION_IDS.map((id) => (
              <label key={id} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="retention" checked={retention === id} onChange={() => setRetention(id)} />
                {t(`ret.${id}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="mt-4">
          <legend className="text-muted mb-2 text-sm">{t("new.who")}</legend>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="radio" name="policy" checked={policy === "organisateurs"} onChange={() => setPolicy("organisateurs")} />
            {t("new.orgs")}
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="radio" name="policy" checked={policy === "tous"} onChange={() => setPolicy("tous")} />
            {t("new.everyone")}
          </label>
        </fieldset>
        <Button className="mt-6" type="submit" disabled={!name.trim()}>
          {t("new.create")}
        </Button>
      </form>
    </Shell>
  );
}
