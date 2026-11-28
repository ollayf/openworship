import { createFileRoute, useLocation } from "@tanstack/react-router";
import { LegalLayout } from "@/components/LegalLayout";
import { APP_NAME, SITE_URL } from "@/lib/appConfig";
import TermsMain from "@/content/terms-main";

const domain = SITE_URL;
const TermsBody = TermsMain;

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: `Terms of Use | ${APP_NAME}` },
      { name: "description", content: `Terms of Use for ${APP_NAME}.` },
      { property: "og:title", content: `Terms of Use | ${APP_NAME}` },
      { property: "og:description", content: `Terms of Use for ${APP_NAME}.` },
      { property: "og:url", content: `${domain}/terms` },
    ],
    links: [{ rel: "canonical", href: `${domain}/terms` }],
  }),
  component: Terms,
});

function Terms() {
  const { hash } = useLocation();
  const section: "offline" | "online" = hash.includes("online") ? "online" : "offline";
  return (
    <LegalLayout active="terms">
      <TermsBody defaultSection={section} />
    </LegalLayout>
  );
}
