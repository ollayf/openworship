import { createFileRoute } from "@tanstack/react-router";
import { SITE_URL } from "@/lib/appConfig";
import UpdatesMain from "@/content/updates-main";

export const Route = createFileRoute("/updates")({
  head: () => ({
    meta: [
      { title: "Updates | OpenWorship" },
      {
        name: "description",
        content: "Release notes and updates for phyto.",
      },
      { property: "og:title", content: "Updates | OpenWorship" },
      {
        property: "og:description",
        content: "Release notes and updates for phyto.",
      },
      {
        property: "og:url",
        content: `${SITE_URL}/updates`,
      },
    ],
    links: [
      {
        rel: "canonical",
        href: `${SITE_URL}/updates`,
      },
    ],
  }),
  component: UpdatesMain,
});
