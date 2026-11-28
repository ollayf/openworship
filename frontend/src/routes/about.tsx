import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME, SITE_URL } from "@/lib/appConfig";
import AboutMain from "@/content/about-main";
import aboutBgMain from "@/assets/about-bg.jpg";

const aboutBg = aboutBgMain;

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: `What is ${APP_NAME}?` },
      {
        name: "description",
        content:
          "phyto is a free, open source presentation tool built for small home worship gatherings.",
      },
      { property: "og:title", content: `What is ${APP_NAME}?` },
      {
        property: "og:description",
        content:
          "phyto is a free, open source presentation tool built for small home worship gatherings.",
      },
      {
        property: "og:url",
        content: `${SITE_URL}/about`,
      },
    ],
    links: [
      {
        rel: "canonical",
        href: `${SITE_URL}/about`,
      },
      { rel: "preload", as: "image", href: aboutBg },
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  return <AboutMain />;
}
