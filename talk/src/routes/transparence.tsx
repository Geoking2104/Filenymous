import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/talk/shell";
import { useI18n } from "@/lib/talk/i18n";

export const Route = createFileRoute("/transparence")({ component: Transparence });

const ROW_KEYS = ["row1", "row2", "row3", "row4", "row5"] as const;

function Transparence() {
  const { t } = useI18n();
  return (
    <Shell>
      <p className="text-subtle text-xs">{t("privacy.kicker")}</p>
      <h1 className="font-serif mt-2 text-4xl">{t("privacy.title")}</h1>
      <p className="text-muted mt-3 max-w-xl">{t("privacy.lead")}</p>

      <h2 className="mt-8 font-serif text-2xl">{t("privacy.kept")}</h2>
      <ul className="text-muted mt-2 max-w-xl list-disc ps-5 text-sm">
        <li>{t("privacy.k1")}</li>
        <li>{t("privacy.k2")}</li>
        <li>{t("privacy.k3")}</li>
        <li>{t("privacy.k4")}</li>
      </ul>

      <h2 className="mt-8 font-serif text-2xl">{t("privacy.split")}</h2>
      <p className="text-muted mt-2 max-w-xl text-sm">{t("privacy.splitBody")}</p>

      <div className="border-line mt-6 overflow-x-auto border-t">
        <table className="w-full min-w-[32rem] text-start text-sm">
          <caption className="sr-only">{t("privacy.caption")}</caption>
          <thead className="text-subtle">
            <tr className="border-line border-b">
              <th className="py-2 pe-3 font-medium">{t("privacy.who")}</th>
              <th className="py-2 pe-3 font-medium">{t("privacy.content")}</th>
              <th className="py-2 font-medium">{t("privacy.identity")}</th>
            </tr>
          </thead>
          <tbody>
            {ROW_KEYS.map((key) => (
              <tr key={key} className="border-line border-b align-top">
                {(["a", "b", "c"] as const).map((cell) => (
                  <td key={cell} className="py-3 pe-3">
                    {t(`${key}.${cell}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-8 font-serif text-2xl">{t("privacy.limits")}</h2>
      <ul className="text-muted mt-2 max-w-xl list-disc ps-5 text-sm">
        <li>{t("privacy.l1")}</li>
        <li>{t("privacy.l2")}</li>
        <li>{t("privacy.l3")}</li>
        <li>{t("privacy.l4")}</li>
        <li>{t("privacy.l5")}</li>
      </ul>
      <p className="text-subtle mt-8 text-sm">
        {t("privacy.files")}{" "}
        <a className="text-fg underline-offset-2 hover:underline" href="https://filenymous.eu/app/" rel="noreferrer">
          filenymous.eu
        </a>
        .
      </p>
    </Shell>
  );
}
