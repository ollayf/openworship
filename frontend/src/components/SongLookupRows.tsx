import { Loader2, Plus } from "lucide-react";
import type { SongResult } from "@/lib/songs";

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function SongLookupRows({
  lookup: { results, busy },
  onPick,
  rowClassName,
  headClassName,
  divided = false,
}: {
  lookup: { results: SongResult[]; busy: boolean };
  onPick: (song: SongResult) => void;
  rowClassName: string;
  headClassName: string;
  divided?: boolean;
}) {
  if (!busy && results.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Song lookup"
      className={divided ? "border-t border-foreground/20" : ""}
    >
      <div
        className={`mono flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground ${headClassName}`}
      >
        Song lookup
        {busy && <Loader2 className="h-3 w-3 animate-spin" aria-label="Looking up songs" />}
      </div>
      {results.map((song, i) => (
        <button
          key={`${song.title}|${song.artist}|${i}`}
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onPick(song)}
          aria-label={song.artist ? `${song.title}, ${song.artist}` : song.title}
          title="Add to set"
          className={`group flex w-full min-w-0 items-center gap-2 text-left text-sm ${rowClassName}`}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate">{song.title}</span>
            <span className="mono block truncate text-[10px] uppercase tracking-wider text-muted-foreground">
              {song.artist}
            </span>
          </span>
          <Plus className="h-4 w-4 shrink-0 opacity-40 group-hover:opacity-100" />
        </button>
      ))}
    </div>
  );
}

export function NewSongRow({
  query,
  onNew,
  rowClassName,
  divided = false,
}: {
  query: string;
  onNew: (name: string) => void;
  rowClassName: string;
  divided?: boolean;
}) {
  const name = query.trim();
  if (!name) return null;
  return (
    <button
      type="button"
      onMouseDown={keepFocus}
      onClick={() => onNew(name)}
      className={`mono flex w-full min-w-0 shrink-0 items-center gap-2 text-left text-xs uppercase tracking-wider ${rowClassName} ${
        divided ? "border-t border-foreground/20" : ""
      }`}
    >
      <Plus className="h-4 w-4 shrink-0" />
      <span className="min-w-0 truncate">
        New Song <span className="normal-case">“{name}”</span>
      </span>
    </button>
  );
}
