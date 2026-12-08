import type { ReactNode } from "react";

export function FollowerMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-black px-6 text-center text-white">
      {typeof children === "string" ? <p>{children}</p> : children}
    </div>
  );
}
