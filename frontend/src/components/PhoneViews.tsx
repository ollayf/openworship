import { useEffect, useRef, useState } from "react";
import type { ViewEntry } from "@/lib/phone-views";

const MONO = { fontFamily: "'Space Mono', monospace" } as const;

export function ViewEntryButtons({
  entries,
  onPick,
}: {
  entries: ViewEntry[];
  onPick: (entry: ViewEntry) => void;
}) {
  return (
    <div className="space-y-2">
      {entries.map((e) => (
        <button
          key={e.key}
          type="button"
          onClick={() => onPick(e)}
          className="block w-full rounded-lg border border-current/40 px-3 pb-[7px] pt-[5px] text-center text-[10px] uppercase tracking-wider transition hover:border-current"
          style={MONO}
        >
          {e.label}
        </button>
      ))}
    </div>
  );
}

export function ViewMenu({
  entries,
  onPick,
  dark = false,
  onOpenChange,
}: {
  entries: ViewEntry[];
  onPick: (entry: ViewEntry) => void;
  dark?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  useEffect(() => {
    if (!open) return;
    const away = (ev: PointerEvent) => {
      if (!ref.current?.contains(ev.target as Node)) {
        setOpenState(false);
        onOpenChange?.(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, onOpenChange]);
  if (!entries.length) return null;
  return (
    <div ref={ref} className={`relative shrink-0 ${dark ? "text-white" : "text-foreground"}`}>
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-9 w-9 items-center justify-center"
      >
        <span className="flex flex-col gap-[5px]">
          <span className="block h-[2px] w-5 bg-current" />
          <span className="block h-[2px] w-5 bg-current" />
          <span className="block h-[2px] w-5 bg-current" />
        </span>
      </button>
      {open && (
        <div
          className={`absolute left-0 top-full z-50 mt-1 w-[192px] origin-top-left rounded-2xl border p-4 shadow-xl duration-150 animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 ${
            dark
              ? "border-white/10 bg-neutral-900 text-white"
              : "border-foreground/10 bg-background text-foreground"
          }`}
          style={{ ...MONO, fontSize: "1rem" }}
        >
          <ViewEntryButtons
            entries={entries}
            onPick={(e) => {
              setOpen(false);
              onPick(e);
            }}
          />
        </div>
      )}
    </div>
  );
}
