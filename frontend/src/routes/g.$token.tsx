import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/g/$token")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/follow/$code", params: { code: params.token }, replace: true });
  },
});
