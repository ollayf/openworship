export const APP_NAME = "OpenWorship";

export const SITE_URL = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? "").replace(
  /\/$/,
  "",
);
