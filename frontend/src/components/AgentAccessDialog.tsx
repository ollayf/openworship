import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { AgentKeyMade, AgentKeyOut } from "@/api/types";
import { ApiError } from "@/api/client";
import {
  CLIENTS,
  lastUsedLabel,
  listAgentKeys,
  makeAgentKey,
  mayMakeKey,
  mcpAddress,
  setupLine,
  switchOffAgentKey,
  type Client,
} from "@/lib/agent-access";
import { useWorkspaces } from "@/lib/workspaces";

const LABEL = "mono text-xs uppercase tracking-wider";
const SMALL = "mono text-[10px] uppercase tracking-wider text-muted-foreground";
const BUTTON =
  "mono uppercase shrink-0 rounded-full border border-foreground px-4 py-1.5 text-xs tracking-wider transition hover:bg-foreground hover:text-background disabled:opacity-40";

function KeyHint({ hint }: { hint: string }) {
  const at = hint.indexOf("…");
  if (at < 0) return <span className="normal-case">{hint}</span>;
  return (
    <span className="normal-case">
      {hint.slice(0, at)}
      <span className="font-sans">…</span>
      {hint.slice(at + 1)}
    </span>
  );
}

function CopyBox({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="relative mt-2 rounded-2xl border border-foreground/30 bg-foreground/5">
      <pre className="mono overflow-x-auto whitespace-pre-wrap break-words p-3 pr-12 text-[11px] leading-relaxed">
        {text}
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="absolute right-2 top-2 rounded-full p-2 transition hover:bg-foreground hover:text-background"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

export function AgentAccessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const me = useWorkspaces((s) => s.me);
  const workspaces = useMemo(() => (me?.workspaces ?? []).filter(mayMakeKey), [me]);
  const [keys, setKeys] = useState<AgentKeyOut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<AgentKeyMade | null>(null);
  const [client, setClient] = useState<Client>("claude-code");
  const newKeyRef = useRef<HTMLDivElement | null>(null);
  const address = mcpAddress(window.location.origin);

  useEffect(() => {
    if (!open) return;
    setKeys(null);
    setFailed(false);
    setMade(null);
    setError(null);
    listAgentKeys()
      .then(setKeys)
      .catch(() => setFailed(true));
  }, [open]);

  useEffect(() => {
    if (made) newKeyRef.current?.scrollIntoView?.({ block: "start" });
  }, [made]);

  useEffect(() => {
    if (!workspaceId && workspaces.length) setWorkspaceId(workspaces[0].id);
  }, [workspaces, workspaceId]);

  const make = async () => {
    if (!workspaceId) return;
    setBusy("make");
    setError(null);
    try {
      const key = await makeAgentKey(workspaceId, name.trim());
      const { secret: _secret, ...listed } = key;
      setMade(key);
      setName("");
      setKeys((prev) => [listed, ...(prev ?? [])]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't make a key. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const switchOff = async (key: AgentKeyOut) => {
    setBusy(key.id);
    setError(null);
    try {
      await switchOffAgentKey(key.id);
      setKeys((prev) => (prev ?? []).filter((k) => k.id !== key.id));
      if (made?.id === key.id) setMade(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't switch it off. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const shownClient = CLIENTS.find((c) => c.id === client) ?? CLIENTS[0];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 rounded-3xl p-8" aria-describedby={undefined}>
        <DialogTitle className="text-2xl font-normal leading-tight">Agent access</DialogTitle>
        <p className="mt-2 text-sm">
          Let an AI agent such as Claude Code, Codex, Cursor or Claude Desktop build songs,
          scripture, messages and sets for you. It acts as you in one workspace, cannot go live or
          change members and settings, and what it deletes goes to Recently deleted.
        </p>

        <div className="catalogue-scroll mt-4 max-h-[65vh] overflow-y-auto pr-1">
          <div className={LABEL}>Address to connect to</div>
          <CopyBox text={address} label="address" />

          <div className={`${LABEL} mt-6`}>Your keys</div>
          {failed ? (
            <p className={`${SMALL} mt-2 text-[var(--brand-red)]`}>
              Couldn&apos;t load. Try again.
            </p>
          ) : keys === null ? (
            <p className={`${SMALL} mt-2`}>Loading</p>
          ) : keys.length === 0 ? (
            <p className={`${SMALL} mt-2`}>No keys yet.</p>
          ) : (
            <ul className="mt-2 space-y-2" data-testid="agent-keys">
              {keys.map((k) => (
                <li key={k.id} className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mono truncate text-sm">
                      {k.name || <KeyHint hint={k.hint} />}
                    </div>
                    <div className={SMALL}>
                      {k.workspace_kind === "personal" ? "Personal" : k.workspace_name} ·{" "}
                      <KeyHint hint={k.hint} /> · {lastUsedLabel(k.last_used_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => switchOff(k)}
                    className={BUTTON}
                  >
                    {busy === k.id ? "Switching off" : "Switch off"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {workspaces.length > 0 && (
            <div className="mt-6">
              <div className={LABEL}>Make a key</div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  value={workspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value)}
                  aria-label="Workspace"
                  className="mono rounded-full border border-foreground bg-background px-3 py-1.5 text-xs uppercase"
                >
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.kind === "personal" ? "Personal" : w.name}
                    </option>
                  ))}
                </select>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="Name (e.g. Claude Code)"
                  aria-label="Key name"
                  className="mono min-w-0 flex-1 rounded-full border border-foreground bg-background px-3 py-1.5 text-xs outline-none"
                />
                <button
                  type="button"
                  disabled={busy !== null || !workspaceId}
                  onClick={make}
                  className={BUTTON}
                >
                  {busy === "make" ? "Making" : "Make key"}
                </button>
              </div>
              <p className={`${SMALL} mt-2`}>
                Up to 5 keys per workspace. In a group only the Owner and Admins can make one.
              </p>
            </div>
          )}

          {error && <p className={`${SMALL} mt-3 text-[var(--brand-red)]`}>{error}</p>}

          {made && (
            <div
              ref={newKeyRef}
              className="mt-6 rounded-2xl border border-foreground p-4"
              data-testid="new-key"
            >
              <div className={LABEL}>Your new key</div>
              <p className="mt-1 text-sm">
                Copy it now: it is shown only once. Anyone holding it can change this
                workspace&apos;s items and sets until you switch it off.
              </p>
              <CopyBox text={made.secret} label="key" />
            </div>
          )}

          <div className={`${LABEL} mt-6`}>Set up your agent</div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="tablist">
            {CLIENTS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={client === c.id}
                onClick={() => setClient(c.id)}
                className={`mono rounded-full border border-foreground px-3 py-1 text-[10px] uppercase tracking-wider transition ${
                  client === c.id ? "bg-foreground text-background" : "hover:bg-foreground/10"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
          <p className={`${SMALL} mt-2`}>{shownClient.where}</p>
          <CopyBox
            text={setupLine(client, address, made?.secret)}
            label={`${shownClient.label} setup`}
          />
          {!made && (
            <p className={`${SMALL} mt-2`}>
              Make a key first: the line then carries it, ready to paste.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
