import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { AgentChangeOut, AgentKeyMade, AgentKeyOut, GroupAgentKeyOut } from "@/api/types";
import { ApiError } from "@/api/client";
import {
  agoLabel,
  changeName,
  changeShown,
  CHANGES_PAGE,
  CLIENTS,
  MUSE_STEPS,
  lastUsedLabel,
  listAgentChanges,
  listAgentKeys,
  listGroupAgentKeys,
  madeLabel,
  makeAgentKey,
  mayMakeKey,
  mcpAddress,
  ownsGroup,
  setupLine,
  switchOffAgentKey,
  undoAgentChange,
  undoQuestion,
  type Client,
} from "@/lib/agent-access";
import { useWorkspaces } from "@/lib/workspaces";
import { switchOffLink } from "@/hooks/use-set-link";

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

function KeyRow({
  k,
  lead,
  tail,
  busy,
  disabled,
  onSwitchOff,
}: {
  k: AgentKeyOut;
  lead: string;
  tail: string;
  busy: boolean;
  disabled: boolean;
  onSwitchOff: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="mono truncate text-sm">{k.name || <KeyHint hint={k.hint} />}</div>
        <div className={SMALL}>
          {lead} · <KeyHint hint={k.hint} /> · {tail}
        </div>
      </div>
      <button type="button" disabled={disabled} onClick={onSwitchOff} className={BUTTON}>
        {busy ? "Switching off" : "Switch off"}
      </button>
    </li>
  );
}

type Switching = AgentKeyOut & { person_name?: string };

function SwitchOffConfirm({
  k,
  onConfirm,
  onCancel,
}: {
  k: Switching | null;
  onConfirm: (k: Switching) => void;
  onCancel: () => void;
}) {
  const named = k ? `“${k.name || k.hint}”` : "";
  return (
    <AlertDialog open={k !== null} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent className="gap-0 rounded-3xl p-8">
        <AlertDialogTitle className="text-2xl font-normal leading-tight">
          Switch off this key?
        </AlertDialogTitle>
        <AlertDialogDescription className="mt-4 text-base text-foreground text-pretty">
          {k?.person_name ? `${k.person_name}'s key ${named}` : `The key ${named}`} stops working at
          once, and the agent using it can no longer change anything. A switched-off key can&apos;t
          be switched on again: a new key is needed.
        </AlertDialogDescription>
        <div className="mt-8 flex gap-3">
          <button
            type="button"
            onClick={() => k && onConfirm(k)}
            className="mono uppercase flex-1 rounded-full bg-[var(--brand-red)] py-2 text-sm text-[var(--brand-white)] transition hover:opacity-90"
          >
            Switch off
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
          >
            Cancel
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CopyBox({
  text,
  label,
  onCopied,
}: {
  text: string;
  label: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopied?.();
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

function LeaveConfirm({
  open,
  onLeave,
  onStay,
}: {
  open: boolean;
  onLeave: () => void;
  onStay: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onStay()}>
      <AlertDialogContent className="gap-0 rounded-3xl p-8">
        <AlertDialogTitle className="text-2xl font-normal leading-tight">
          Close without copying the key?
        </AlertDialogTitle>
        <AlertDialogDescription className="mt-4 text-base text-foreground text-pretty">
          Your new key won&apos;t be shown again. If you close now, you&apos;ll need to make another
          one.
        </AlertDialogDescription>
        <div className="mt-8 flex gap-3">
          <button
            type="button"
            onClick={onLeave}
            className="mono uppercase flex-1 rounded-full bg-[var(--brand-red)] py-2 text-sm text-[var(--brand-white)] transition hover:opacity-90"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onStay}
            className="mono uppercase flex-1 rounded-full border border-foreground bg-transparent py-2 text-sm transition hover:bg-foreground hover:text-background"
          >
            Cancel
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AgentAccessDialog({
  open,
  onOpenChange,
  startWorkspaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startWorkspaceId?: string;
}) {
  const me = useWorkspaces((s) => s.me);
  const workspaces = useMemo(() => (me?.workspaces ?? []).filter(mayMakeKey), [me]);
  const owned = useMemo(() => (me?.workspaces ?? []).filter(ownsGroup), [me]);
  const ownedIds = owned.map((w) => w.id).join(",");
  const [keys, setKeys] = useState<AgentKeyOut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [groupKeys, setGroupKeys] = useState<Record<string, GroupAgentKeyOut[] | "failed">>({});
  const [changes, setChanges] = useState<AgentChangeOut[] | null>(null);
  const [changesFailed, setChangesFailed] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; question: string } | null>(null);
  const [more, setMore] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [switching, setSwitching] = useState<Switching | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<AgentKeyMade | null>(null);
  const [keyCopied, setKeyCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [client, setClient] = useState<Client>("muse");
  const newKeyRef = useRef<HTMLDivElement | null>(null);
  const address = mcpAddress(window.location.origin);

  useEffect(() => {
    if (!open) return;
    setKeys(null);
    setFailed(false);
    setMade(null);
    setKeyCopied(false);
    setLeaving(false);
    if (startWorkspaceId) setWorkspaceId(startWorkspaceId);
    setError(null);
    setChanges(null);
    setChangesFailed(false);
    setChangeError(null);
    setAsking(null);
    listAgentKeys()
      .then(setKeys)
      .catch(() => setFailed(true));
    setMore(false);
    listAgentChanges()
      .then((found) => {
        setChanges(found);
        setMore(found.length === CHANGES_PAGE);
      })
      .catch(() => setChangesFailed(true));
  }, [open, startWorkspaceId]);

  useEffect(() => {
    if (!open) return;
    setGroupKeys({});
    for (const id of ownedIds ? ownedIds.split(",") : []) {
      listGroupAgentKeys(id)
        .then((found) => setGroupKeys((prev) => ({ ...prev, [id]: found })))
        .catch(() => setGroupKeys((prev) => ({ ...prev, [id]: "failed" })));
    }
  }, [open, ownedIds]);

  useEffect(() => {
    if (made) newKeyRef.current?.scrollIntoView?.({ block: "start" });
  }, [made]);

  useEffect(() => {
    if (workspaces.length) setWorkspaceId((current) => current || workspaces[0].id);
  }, [workspaces]);

  const make = async () => {
    if (!workspaceId) return;
    setBusy("make");
    setError(null);
    try {
      const key = await makeAgentKey(workspaceId, name.trim());
      const { secret: _secret, ...listed } = key;
      setMade(key);
      setKeyCopied(false);
      setName("");
      setKeys((prev) => [listed, ...(prev ?? [])]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't make a key. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const switchOff = async (key: AgentKeyOut) => {
    setSwitching(null);
    setBusy(key.id);
    setError(null);
    try {
      await switchOffAgentKey(key.id);
      setKeys((prev) => (prev ?? []).filter((k) => k.id !== key.id));
      setGroupKeys((prev) => {
        const listed = prev[key.workspace_id];
        if (!Array.isArray(listed)) return prev;
        return { ...prev, [key.workspace_id]: listed.filter((k) => k.id !== key.id) };
      });
      if (made?.id === key.id) setMade(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't switch it off. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const undo = async (change: AgentChangeOut, force = false) => {
    setBusy(change.id);
    setChangeError(null);
    setAsking(null);
    try {
      const undone = await undoAgentChange(change.id, force);
      setChanges((prev) => (prev ?? []).map((c) => (c.id === undone.id ? undone : c)));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && !force) {
        setAsking({ id: change.id, question: undoQuestion(e.detail) });
      } else setChangeError(e instanceof ApiError ? e.message : "Couldn't undo it. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const linkOff = async (change: AgentChangeOut) => {
    setBusy(change.id);
    setChangeError(null);
    setAsking(null);
    try {
      await switchOffLink(change.target_id);
      setChanges((prev) =>
        (prev ?? []).map((c) =>
          c.target_id === change.target_id && c.action === "link_on"
            ? { ...c, set_link_on: false }
            : c,
        ),
      );
    } catch (e) {
      setChangeError(
        e instanceof ApiError ? e.message : "Couldn't switch the Set link off. Try again.",
      );
    } finally {
      setBusy(null);
    }
  };

  const showMore = async () => {
    const last = changes?.[changes.length - 1];
    if (!last) return;
    setBusy("more");
    setChangeError(null);
    try {
      const found = await listAgentChanges({ created_at: last.created_at, id: last.id });
      setChanges((prev) => {
        const known = new Set((prev ?? []).map((c) => c.id));
        return [...(prev ?? []), ...found.filter((c) => !known.has(c.id))];
      });
      setMore(found.length === CHANGES_PAGE);
    } catch (e) {
      setChangeError(e instanceof ApiError ? e.message : "Couldn't load more. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const shownClient = CLIENTS.find((c) => c.id === client) ?? CLIENTS[0];
  const keyCopiedNow = () => setKeyCopied(true);

  const change = (next: boolean) => {
    if (!next && made && !keyCopied) setLeaving(true);
    else onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="gap-0 rounded-3xl p-8" aria-describedby={undefined}>
        <DialogTitle className="text-2xl font-normal leading-tight">Agent access</DialogTitle>
        <p className="mt-2 text-sm">
          Let an AI agent such as Muse, Claude Code, Codex, Cursor or Claude Desktop build songs,
          scripture, messages and sets for you. It acts as you in one workspace, cannot go live or
          change members and settings, what it deletes goes to Recently deleted, and what it changes
          can be undone below for 30 days.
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
                <KeyRow
                  key={k.id}
                  k={k}
                  lead={k.workspace_kind === "personal" ? "Personal" : k.workspace_name}
                  tail={lastUsedLabel(k.last_used_at)}
                  busy={busy === k.id}
                  disabled={busy !== null}
                  onSwitchOff={() => setSwitching(k)}
                />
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
                Up to 5 keys of your own per workspace. In a group only the Owner and Admins can
                make one.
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
              <CopyBox text={made.secret} label="key" onCopied={keyCopiedNow} />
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
          {client === "muse" ? (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm" data-testid="muse-steps">
              {MUSE_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : (
            <p className={`${SMALL} mt-2`}>{shownClient.where}</p>
          )}
          <CopyBox
            text={setupLine(client, address, made?.secret)}
            label={client === "muse" ? "Muse message" : `${shownClient.label} setup`}
            onCopied={made ? keyCopiedNow : undefined}
          />
          {!made && (
            <p className={`${SMALL} mt-2`}>
              {client === "muse"
                ? "Make a key first: the message then carries it, ready to paste."
                : "Make a key first: the line then carries it, ready to paste."}
            </p>
          )}

          {owned.map((w) => {
            const listed = groupKeys[w.id];
            const others = Array.isArray(listed) ? listed.filter((k) => !k.mine) : [];
            return (
              <div key={w.id} className="mt-6" data-testid="group-agent-keys">
                <div className={LABEL}>Other people&apos;s keys in {w.name}</div>
                {listed === "failed" ? (
                  <p className={`${SMALL} mt-2 text-[var(--brand-red)]`}>
                    Couldn&apos;t load. Try again.
                  </p>
                ) : listed === undefined ? (
                  <p className={`${SMALL} mt-2`}>Loading</p>
                ) : others.length === 0 ? (
                  <p className={`${SMALL} mt-2`}>No one else has a key.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {others.map((k) => (
                      <KeyRow
                        key={k.id}
                        k={k}
                        lead={k.person_name}
                        tail={`${madeLabel(k.created_at)} · ${lastUsedLabel(k.last_used_at)}`}
                        busy={busy === k.id}
                        disabled={busy !== null}
                        onSwitchOff={() => setSwitching(k)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}

          <div className="mt-6">
            <div className={LABEL}>Recent changes by Agents</div>
            {changesFailed ? (
              <p className={`${SMALL} mt-2 text-[var(--brand-red)]`}>
                Couldn&apos;t load. Try again.
              </p>
            ) : changes === null ? (
              <p className={`${SMALL} mt-2`}>Loading</p>
            ) : changes.length === 0 ? (
              <p className={`${SMALL} mt-2`}>No changes by Agents in the last 30 days.</p>
            ) : (
              <ul className="mt-2 space-y-2" data-testid="agent-changes">
                {changes.map((c) => {
                  const shown = changeShown(c);
                  return (
                    <li key={c.id} data-change={c.id}>
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">{changeName(c)}</div>
                          <div className={SMALL}>
                            {shown.word} · {c.target_kind === "item" ? "Item" : "Set"} ·{" "}
                            {c.workspace_kind === "personal" ? "Personal" : c.workspace_name} ·{" "}
                            {c.key_name || "Unnamed key"}
                            {c.mine ? "" : ` · ${c.person_name}`} · {agoLabel(c.created_at)}
                          </div>
                        </div>
                        {shown.button ? (
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => (shown.button === "Switch off" ? linkOff(c) : undo(c))}
                            className={BUTTON}
                          >
                            {busy === c.id
                              ? {
                                  Restore: "Restoring",
                                  Undo: "Undoing",
                                  "Switch off": "Switching off",
                                }[shown.button]
                              : shown.button}
                          </button>
                        ) : shown.state ? (
                          <span className={`${SMALL} shrink-0`}>{shown.state}</span>
                        ) : null}
                      </div>
                      {asking?.id === c.id && (
                        <div className="mt-2 rounded-2xl border border-foreground/20 p-4">
                          <p className="mono text-xs uppercase leading-relaxed tracking-wider">
                            {asking.question}
                          </p>
                          <div className="mt-3 flex gap-3">
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => undo(c, true)}
                              className={BUTTON}
                            >
                              Undo anyway
                            </button>
                            <button
                              type="button"
                              onClick={() => setAsking(null)}
                              className={BUTTON}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {more && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={showMore}
                className={`${BUTTON} mt-3`}
              >
                {busy === "more" ? "Loading" : "Show more"}
              </button>
            )}
            {changeError && (
              <p className={`${SMALL} mt-3 text-[var(--brand-red)]`}>{changeError}</p>
            )}
          </div>
        </div>
        <SwitchOffConfirm k={switching} onConfirm={switchOff} onCancel={() => setSwitching(null)} />
        <LeaveConfirm
          open={leaving}
          onLeave={() => {
            setLeaving(false);
            onOpenChange(false);
          }}
          onStay={() => setLeaving(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
