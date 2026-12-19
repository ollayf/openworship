export type PhoneView = "remote" | "screen" | "sheet";

export interface ViewCodes {
  projection: string;
  sheet: string;
  join: string;
}

export interface ViewEntry {
  key: PhoneView | "home";
  label: string;
  href: string;
}

export function viewEntries({
  on,
  codes,
  signedIn,
  mayControl,
}: {
  on: PhoneView;
  codes: ViewCodes | null;
  signedIn: boolean;
  mayControl: boolean | null;
}): ViewEntry[] {
  const entries: ViewEntry[] = [];
  if (codes) {
    const remote = `/live/${codes.join}`;
    if (on !== "remote" && !signedIn) {
      entries.push({
        key: "remote",
        label: "Remote",
        href: `/login?next=${encodeURIComponent(remote)}`,
      });
    } else if (on !== "remote" && mayControl === true) {
      entries.push({ key: "remote", label: "Remote", href: remote });
    }
    if (on !== "screen") {
      entries.push({ key: "screen", label: "Screen", href: `/projection/${codes.projection}` });
    }
    if (on !== "sheet") {
      entries.push({ key: "sheet", label: "Sheet", href: `/sheet/${codes.sheet}` });
    }
  }
  if (on === "remote" || (on === "screen" && signedIn)) {
    entries.push({ key: "home", label: "Home", href: "/" });
  }
  return entries;
}

export function codeOf(url: string | null): string | null {
  if (!url) return null;
  return url.split("/").filter(Boolean).pop() ?? null;
}
