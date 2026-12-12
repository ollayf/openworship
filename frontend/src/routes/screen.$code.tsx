import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/screen/$code")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/projection/$code", params: { code: params.code }, replace: true });
  },
});
