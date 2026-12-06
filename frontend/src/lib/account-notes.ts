/**
 * Copy for using phyto without an account (drafts OK'd Nov 8; final wording
 * goes to him with the test push). One place, so the landing notice, Settings
 * and the desktop home can't drift apart.
 */

/** Small all-caps mono note. Full width: no text-pretty / text-balance,
 *  which pull lines in and leave a gap on the right (his rule, Nov 14). */
export const ACCOUNT_NOTE_CLASS =
  "mono w-full text-[10px] uppercase leading-snug tracking-wider text-foreground/60";

/** One-time notice on tapping "Use without an account" (the app). */
export const NO_ACCOUNT_NOTICE =
  "Your data will only be saved on this device. To sync your data and access online features, sign in.";
/** Under the notice's buttons, in red, on one line (no full stop). */
export const NO_ACCOUNT_WARNING = "Deleting the app loses your data permanently";

/** Signed-out desktop home in a browser, near Sign in. */
export const NO_ACCOUNT_BROWSER =
  "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";

export const VISITOR_WARNING_CLASS =
  "mono w-full text-xs uppercase leading-snug tracking-wider text-foreground";

export const SIGN_IN_LOSES_WORK =
  "What you made without an account will not be in your account. Signing in now loses it.";

export const SIGN_OUT_KEEPS_WORK = "Your Items and Sets stay in your account.";

export const VISITOR_SCRIPTURE_HINT = "Add a manual verse, an image or a point to build a message.";

export const ITEM_GONE_WITHOUT_ACCOUNT =
  "Items made without an account are not saved, and are gone after a reload or in another tab.";

/** The app's Settings top row, by Sign in. */
export const NO_ACCOUNT_SHORT =
  "Your data is saved only on this device. To sync your data and access online features, sign in.";

/** What each account-only control shows in its place when signed out. */
export const REQUIRES_ACCOUNT = {
  moreGatherings: "More than one gathering requires an account.",
  videoUpload: "Uploading videos requires an account.",
  scriptureImport: "Importing scripture requires an account.",
} as const;
