import { createRootRoute, HeadContent, Outlet } from "@tanstack/react-router";
import { I18nProvider } from "@/lib/talk/i18n";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Filenymous Talk" },
      { name: "description", content: "Messagerie de cercles. Sans numéro, sans compte." },
      { name: "theme-color", content: "#09090b" },
    ],
  }),
  component: () => (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        <I18nProvider>
          <Outlet />
        </I18nProvider>
      </body>
    </html>
  ),
});
