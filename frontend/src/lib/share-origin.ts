export function isViewerPath(pathname: string): boolean {
  return (
    pathname.startsWith("/g/") ||
    pathname.startsWith("/follow/") ||
    pathname.startsWith("/screen/") ||
    pathname.startsWith("/live/")
  );
}

export function shareOriginHere(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function liveLinkUrl(code: string): string {
  return `${shareOriginHere()}/follow/${code}`;
}

export function inAppPath(shareUrl: string): string {
  try {
    const u = new URL(shareUrl);
    return u.pathname + u.search;
  } catch {
    return shareUrl;
  }
}
