import { ChordLine } from "@/components/ChordLine";
import { dismissNoChordsNotice } from "@/lib/no-chords-notice";

export const NO_CHORDS_EXAMPLE = "(G)Amazing (C)grace";

export function NoChordsNotice({
  multilang = false,
  compact = false,
}: {
  multilang?: boolean;
  compact?: boolean;
}) {
  return (
    <section
      aria-label="No chords yet"
      className={`${compact ? "text-xs" : "text-sm"} space-y-3 leading-relaxed`}
    >
      <h2 className="mono text-[10px] uppercase tracking-wider">No chords yet</h2>
      <p>
        This song has no chords yet. To add one, type it in round brackets just before the word it
        lands on.
      </p>
      <div className="grid grid-cols-[auto_1fr] items-end gap-x-4 gap-y-2">
        <span className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
          You type
        </span>
        <code className="mono">{NO_CHORDS_EXAMPLE}</code>
        <span className="mono text-[10px] uppercase tracking-wider text-muted-foreground">
          It shows
        </span>
        <ChordLine
          line={NO_CHORDS_EXAMPLE}
          chords={{ key: "G", display: "letters" }}
          show
          className="leading-relaxed"
          chordClassName="mono text-[0.8em]"
        />
      </div>
      <p>
        Pasting a chord sheet with the chords above the words works too: they are picked up by
        themselves.
      </p>
      {multilang && <p>In a song with several languages, type chords in the first language.</p>}
      <button
        type="button"
        onClick={dismissNoChordsNotice}
        className="pill mono h-7 border border-foreground px-3 text-[10px] uppercase tracking-wider transition hover:bg-muted"
      >
        Don&rsquo;t show again
      </button>
    </section>
  );
}
