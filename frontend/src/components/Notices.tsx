import { X } from "lucide-react";
import { dismiss, useNotices } from "@/lib/notice";

export function Notices() {
  const notices = useNotices((s) => s.notices);
  if (notices.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-[100] flex flex-col items-center gap-2 px-4">
      {notices.map((n) => (
        <div
          key={n.id}
          role="status"
          className={`pointer-events-auto flex max-w-xl items-center gap-3 rounded-full border px-5 py-2.5 text-sm shadow-lg ${
            n.tone === "error"
              ? "border-[var(--brand-red)] bg-background text-[var(--brand-red)]"
              : "border-foreground bg-foreground text-background"
          }`}
        >
          <span className="text-pretty">{n.text}</span>
          <button
            type="button"
            onClick={() => dismiss(n.id)}
            aria-label="Dismiss"
            className="shrink-0 opacity-70 transition hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
