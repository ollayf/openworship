export function isViewerPath(pathname: string): boolean {
  return (
    pathname.startsWith("/sheet/") ||
    pathname.startsWith("/projection/") ||
    pathname.startsWith("/g/") ||
    pathname.startsWith("/follow/") ||
    pathname.startsWith("/screen/") ||
    pathname.startsWith("/live/")
  );
}

export function inAppPath(shareUrl: string): string {
  try {
    const u = new URL(shareUrl);
    return u.pathname + u.search;
  } catch {
    return shareUrl;
  }
}
