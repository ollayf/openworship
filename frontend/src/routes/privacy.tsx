import { createFileRoute, useLocation } from "@tanstack/react-router";
import { LegalLayout } from "@/components/LegalLayout";
import { APP_NAME, SITE_URL } from "@/lib/appConfig";
import PrivacyMain from "@/content/privacy-main";

const domain = SITE_URL;
const PrivacyBody = PrivacyMain;

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: `Privacy Policy | ${APP_NAME}` },
      { name: "description", content: `How ${APP_NAME} collects, stores, and uses your data.` },
      { property: "og:title", content: `Privacy Policy | ${APP_NAME}` },
      {
        property: "og:description",
        content: `How ${APP_NAME} collects, stores, and uses your data.`,
      },
      { property: "og:url", content: `${domain}/privacy` },
    ],
    links: [{ rel: "canonical", href: `${domain}/privacy` }],
  }),
  component: Privacy,
});

function Privacy() {
  const { hash } = useLocation();
  const section: "offline" | "online" = hash.includes("online") ? "online" : "offline";
  return (
    <LegalLayout active="privacy">
      <PrivacyBody defaultSection={section} />
    </LegalLayout>
  );
}
