import { createFileRoute } from "@tanstack/react-router";
import { FollowerMessage } from "@/components/FollowerViewer";
import { LINK_ENDED } from "@/lib/live-words";

export const Route = createFileRoute("/follow/$code")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex" }],
  }),
  component: () => <FollowerMessage>{LINK_ENDED}</FollowerMessage>,
});
