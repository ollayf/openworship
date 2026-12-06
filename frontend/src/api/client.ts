import { getSignIn } from "@/adapters/signin";
import { useAuthStore } from "@/lib/authStore";
import { useServerConfig } from "@/lib/server-config";
import type { ClientConfig } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(ApiError.messageOf(status, detail));
  }

  static messageOf(status: number, detail: unknown): string {
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) {
      const m = (detail as { message?: unknown }).message;
      if (typeof m === "string") return m;
    }
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
    if (status === 0) return "You're offline. Check your connection and try again.";
    return `Request failed (${status})`;
  }

  get current(): unknown {
    const d = this.detail as { current?: unknown } | null;
    return d && typeof d === "object" ? d.current : undefined;
  }
}

type Options = {
  body?: unknown;
  form?: FormData;
  auth?: boolean;
  signal?: AbortSignal;
  keepalive?: boolean;
};

type UnauthorizedHandler = (accountDeleted: boolean) => Promise<boolean>;

let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(fn: UnauthorizedHandler | null) {
  onUnauthorized = fn;
}

async function accountDeleted(res: Response): Promise<boolean> {
  try {
    const data = await res.clone().json();
    return data?.detail?.code === "account_deleted";
  } catch {
    return false;
  }
}

async function send(
  method: string,
  path: string,
  opts: Options,
  retried: boolean,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.auth !== false) {
    const token = await getSignIn().then((s) => s.token());
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const keepalive = !!opts.keepalive && typeof body === "string" && body.length < 60_000;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body, signal: opts.signal, keepalive });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, null);
  }
  if (
    res.status === 401 &&
    opts.auth !== false &&
    onUnauthorized &&
    (headers.Authorization || useAuthStore.getState().session)
  ) {
    if (await accountDeleted(res)) await onUnauthorized(true);
    else if (!retried && (await onUnauthorized(false))) return send(method, path, opts, true);
  }
  return res;
}

export async function api<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  const res = await send(method, path, opts, false);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.detail ?? data);
  return data as T;
}

export const get = <T>(path: string, opts?: Options) => api<T>("GET", path, opts);
export const post = <T>(path: string, body?: unknown, opts?: Options) =>
  api<T>("POST", path, { ...opts, body });
export const put = <T>(path: string, body?: unknown, opts?: Options) =>
  api<T>("PUT", path, { ...opts, body });
export const patch = <T>(path: string, body?: unknown, opts?: Options) =>
  api<T>("PATCH", path, { ...opts, body });
export const del = <T>(path: string, opts?: Options) => api<T>("DELETE", path, opts);

let config: Promise<ClientConfig> | null = null;

export function clientConfig(): Promise<ClientConfig> {
  config ??= api<ClientConfig>("GET", "/config", { auth: false }).then(
    (loaded) => {
      useServerConfig.setState({ config: loaded });
      return loaded;
    },
    (e) => {
      config = null;
      throw e;
    },
  );
  return config;
}
