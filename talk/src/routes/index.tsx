import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/talk/shell";
import { useI18n } from "@/lib/talk/i18n";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const { t } = useI18n();
  return (
    <Shell>
      <div className="text-muted flex h-full items-center justify-center px-6 text-center text-sm">{t("desk.pick")}</div>
    </Shell>
  );
}
