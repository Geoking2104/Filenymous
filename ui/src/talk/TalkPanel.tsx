/** Talk entry inside the Filenymous shell. Opens the circle messenger. */
import { useTranslation } from "react-i18next";

export default function TalkPanel() {
  const { t } = useTranslation();
  return (
    <div className="pz-card" data-testid="talk-panel">
      <p className="pz-service-lead">{t("home.talk.lead")}</p>
      <ul className="pz-benefits">
        <li><span className="pz-check">✓</span><span><strong>{t("home.talk.b1")}</strong><small>{t("home.talk.b1d")}</small></span></li>
        <li><span className="pz-check">✓</span><span><strong>{t("home.talk.b2")}</strong><small>{t("home.talk.b2d")}</small></span></li>
        <li><span className="pz-check">✓</span><span><strong>{t("home.talk.b3")}</strong><small>{t("home.talk.b3d")}</small></span></li>
      </ul>
      <a className="pz-btn pz-btn-block" href="/talk/" data-testid="talk-open">{t("home.talk.cta")}</a>
      <p className="pz-teaser">{t("home.talk.note")}</p>
    </div>
  );
}
